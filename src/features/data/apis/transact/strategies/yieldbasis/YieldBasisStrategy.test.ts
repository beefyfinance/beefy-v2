import {
  BaseError,
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  parseAbi,
} from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenEntity } from '../../../../entities/token.ts';
import type { VaultStandard } from '../../../../entities/vault.ts';
import { bn, erc20Token, makeState, nativeToken } from '../../helpers/same-balance.test-helper.ts';
import type { YieldBasisDepositOption } from '../../transact-types.ts';
import { StandardVaultType } from '../../vaults/StandardVaultType.ts';
import { QuoteYieldBasisDepositError } from '../error.ts';
import type { ZapTransactHelpers } from '../IStrategy.ts';
import { YieldBasisStrategy } from './YieldBasisStrategy.ts';

const read = vi.hoisted(() => ({
  calc_debt: vi.fn(),
  is_killed: vi.fn(),
  preview_deposit: vi.fn(),
  previewDeposit: vi.fn(),
  amm: vi.fn(),
  value_change: vi.fn(),
  max_debt: vi.fn(),
}));
vi.mock('../../../rpc-contract/viem-contract.ts', () => ({
  fetchContract: (address: string) => {
    const { calc_debt, is_killed, amm, preview_deposit, previewDeposit, value_change, max_debt } =
      read;
    const byAddress: Record<string, object> = {
      '0xF3a2bf354C28a1e0C84033f3ba3379e223F56E6A': { calc_debt },
      [`0x${'2'.repeat(40)}`]: { is_killed, amm, preview_deposit },
      [`0x${'3'.repeat(40)}`]: { previewDeposit },
      '0xamm': { value_change, max_debt },
    };
    return { read: byAddress[address] };
  },
}));

const token = (symbol: string, digit: string, decimals = 18) =>
  erc20Token('ethereum', symbol, symbol, `0x${digit.repeat(40)}`, decimals);
const wnative = token('WETH', '1');
const native = nativeToken('ethereum', 'ETH');
const cbBtc = token('cbBTC', '5', 8);
const ybToken = token('yb-WETH', '2');
const want = token('staked-yb-WETH', '3');
const moo = token('moo', '4');

const vault = {
  id: 'yb-eth',
  type: 'standard',
  chainId: 'ethereum',
  depositTokenAddress: want.address,
  contractAddress: moo.address,
  assetIds: ['WETH'],
} as unknown as VaultStandard;
const option = { id: 'yb', vaultId: vault.id, chainId: 'ethereum' } as YieldBasisDepositOption;

function makeStrategy(asset: TokenEntity = wnative) {
  const state = makeState({});
  const tokens = [native, wnative, cbBtc, ybToken, want, moo];
  state.entities.tokens.byChainId.ethereum = {
    byId: Object.fromEntries(tokens.map(t => [t.id, t.address])),
    byAddress: Object.fromEntries(tokens.map(t => [t.address, t])),
    native: native.id,
    wnative: wnative.id,
  } as never;
  Object.assign(state.entities.tokens, { prices: { byOracleId: {} } });
  const getState = () => state;
  return new YieldBasisStrategy(
    { strategyId: 'yieldbasis', ybToken: ybToken.address, asset: asset.address },
    {
      vault,
      vaultType: new StandardVaultType(vault, getState),
      zap: { manager: '0xmanager', router: '0xrouter' },
      getState,
    } as unknown as ZapTransactHelpers
  );
}

const quote = (input: TokenEntity = wnative, asset?: TokenEntity) =>
  makeStrategy(asset).fetchDepositQuote([{ token: input, amount: bn('1'), max: false }], option);

function revert(reason?: string) {
  const abi = parseAbi(['error Error(string)']);
  const data = reason ? encodeErrorResult({ abi, errorName: 'Error', args: [reason] }) : '0x';
  const functionName = 'preview_deposit';
  const cause = new ContractFunctionRevertedError({ abi, data, functionName });
  return new ContractFunctionExecutionError(cause, { abi, functionName, args: [] });
}

describe('YieldBasisStrategy deposit quote', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    read.calc_debt.mockResolvedValue(5n);
    read.is_killed.mockResolvedValue(false);
    read.preview_deposit.mockResolvedValue(7n);
    read.previewDeposit.mockResolvedValue(2n * 10n ** 18n);
    read.amm.mockResolvedValue('0xamm');
    read.value_change.mockResolvedValue({ p_o: 1n, value: 10n });
    read.max_debt.mockResolvedValue(100n);
  });

  it('quotes an open market with the debt limit enforced', async () => {
    const { outputs } = await quote();
    expect(outputs[0].amount.toString(10)).toBe('2');
    expect(read.calc_debt).toHaveBeenCalledWith([ybToken.address, 10n ** 18n]);
    expect(read.preview_deposit).toHaveBeenCalledWith([10n ** 18n, 5n, true]);
    expect(read.previewDeposit).toHaveBeenCalledWith([7n]);
  });

  it.each([
    ['native', native, wnative, 10n ** 18n],
    ['8 decimals', cbBtc, cbBtc, 10n ** 8n],
  ])('quotes a %s input in its own decimals', async (_, input, asset, wei) => {
    await quote(input, asset);
    expect(read.preview_deposit).toHaveBeenCalledWith([wei, 5n, true]);
  });

  it.each(['Unsafe max', 'Unsafe min'])('reports "%s" as closed', async reason => {
    read.preview_deposit.mockRejectedValue(revert(reason));
    await expect(quote()).rejects.toMatchObject({ reason: 'closed' });
    expect(read.value_change).not.toHaveBeenCalled();
  });

  it('reports a revert without a reason as closed only if the AMM is out of range', async () => {
    const error = revert();
    read.preview_deposit.mockRejectedValue(error);
    await expect(quote()).rejects.toBe(error);
    read.value_change.mockRejectedValue(revert('Unsafe max'));
    await expect(quote()).rejects.toMatchObject({ reason: 'closed' });
  });

  it.each([
    [49n, 'over-limit'],
    [50n, 'closed'],
    [51n, 'closed'],
  ])('reports "Debt too high" with %s of 50 used as %s', async (value, reason) => {
    read.preview_deposit.mockRejectedValue(revert('Debt too high'));
    read.value_change.mockResolvedValue({ p_o: 1n, value });
    await expect(quote()).rejects.toMatchObject({ reason });
    expect(read.value_change).toHaveBeenCalledWith([0n, 0n, true]);
  });

  it('falls back to what the preview said when the AMM cannot be read', async () => {
    read.max_debt.mockRejectedValue(new BaseError('rpc down'));
    read.preview_deposit.mockRejectedValue(revert('Debt too high'));
    await expect(quote()).rejects.toMatchObject({ reason: 'over-limit' });
    const error = revert();
    read.preview_deposit.mockRejectedValue(error);
    await expect(quote()).rejects.toBe(error);
  });

  it('does not read the AMM when the preview failed without a revert', async () => {
    read.preview_deposit.mockRejectedValue(new BaseError('rpc down'));
    await expect(quote()).rejects.toThrow('rpc down');
    expect(read.value_change).not.toHaveBeenCalled();
  });

  it.each(['calc_debt', 'is_killed', 'amm', 'previewDeposit'] as const)(
    'passes a failed %s through',
    async name => {
      const error = new BaseError('rpc down');
      read[name].mockRejectedValue(error);
      await expect(quote()).rejects.toBe(error);
    }
  );

  it('keeps the reason when serialized', () => {
    const error = new QuoteYieldBasisDepositError('over-limit').serialize();
    expect(QuoteYieldBasisDepositError.match(error)).toBe(true);
    expect(error.reason).toBe('over-limit');
  });

  it('reports a killed market as closed', async () => {
    read.is_killed.mockResolvedValue(true);
    await expect(quote()).rejects.toMatchObject({ reason: 'closed' });
    expect(read.preview_deposit).not.toHaveBeenCalled();
  });

  it('passes an unknown revert through', async () => {
    const error = revert('Something else');
    read.preview_deposit.mockRejectedValue(error);
    await expect(quote()).rejects.toBe(error);
  });

  it('still quotes the yb token while the market is closed, as it is only staked', async () => {
    read.is_killed.mockResolvedValue(true);
    read.preview_deposit.mockRejectedValue(revert('Unsafe max'));
    const { outputs } = await quote(ybToken);
    expect(outputs[0].amount.toString(10)).toBe('2');
  });
});
