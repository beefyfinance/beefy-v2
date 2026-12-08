import BigNumber from 'bignumber.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenEntity } from '../../../../entities/token.ts';
import type { ZapTransactHelpers } from '../IStrategy.ts';
import {
  baseNative,
  baseUsdc,
  baseWeth,
  erc20Token,
  makeState,
} from '../../helpers/same-balance.test-helper.ts';
import { VaultSourceHandler } from '../../handlers/vault/VaultSourceHandler.ts';
import { VaultToVaultSingleTokenStrategy } from './VaultToVaultSingleTokenStrategy.ts';

const { enumerate, enumerateDst, pageOptions, srcOptions } = vi.hoisted(() => ({
  enumerate: vi.fn(),
  enumerateDst: vi.fn(),
  pageOptions: { deposit: vi.fn(), withdraw: vi.fn() },
  srcOptions: { deposit: vi.fn(), withdraw: vi.fn() },
}));

const composable = (fetchDepositOptions: unknown, fetchWithdrawOptions: unknown) => ({
  fetchDepositUserlessZapBreakdown: vi.fn(),
  fetchWithdrawUserlessZapBreakdown: vi.fn(),
  fetchDepositOptions,
  fetchWithdrawOptions,
});

vi.mock('./enumeration.ts', () => ({
  enumerateSameChainSrcCandidates: enumerate,
  enumerateSameChainDstCandidates: enumerateDst,
  findSameChainSrcVaults: () => [{ vaultId: 'src', chainId: 'base' }],
}));
vi.mock('../../../instances.ts', () => ({
  getTransactApi: async () => ({
    getHelpersForVault: async (vaultId: string) => ({ vault: { id: vaultId }, zap: {} }),
    getInnerZapStrategiesForVault: async (helpers: ZapTransactHelpers) =>
      helpers.vault.id === 'dest' ?
        [composable(pageOptions.deposit, pageOptions.withdraw)]
      : [composable(srcOptions.deposit, srcOptions.withdraw)],
  }),
}));
vi.mock('../../../../selectors/wallet.ts', () => ({ selectWalletAddress: () => '0xuser' }));

const srcShare = erc20Token(
  'base',
  'mooSrc',
  'mooSrc',
  '0xaaaa00000000000000000000000000000000aaaa',
  18
);
const destLp = erc20Token('base', 'LP', 'LP', '0xbbbb00000000000000000000000000000000bbbb', 18);
const dai = erc20Token('base', 'DAI', 'DAI', '0xdddd00000000000000000000000000000000dddd', 18);

const state = makeState();
const baseTokens = state.entities.tokens.byChainId.base!;
for (const token of [srcShare, destLp, dai]) {
  baseTokens.byAddress[token.address.toLowerCase()] = token;
}
Object.assign(state, { ui: { transact: { swapSlippage: 0.01 } } });
Object.assign(state.entities, {
  vaults: {
    byId: {
      src: { id: 'src', chainId: 'base', contractAddress: srcShare.address },
      other: { id: 'other', chainId: 'base', contractAddress: srcShare.address },
    },
  },
});

const helpers = {
  vault: {
    id: 'dest',
    chainId: 'base',
    depositTokenAddress: destLp.address,
    receiptTokenAddress: destLp.address,
  },
  getState: () => state,
} as unknown as ZapTransactHelpers;
const strategy = new VaultToVaultSingleTokenStrategy(
  { strategyId: 'vault-to-vault-single-token' },
  helpers
);

const curveIn = (via: 'direct' | 'aggregator', token: TokenEntity) => ({
  strategyId: 'curve',
  via,
  inputs: [token],
  wantedOutputs: [destLp],
});
const curveOut = (via: 'direct' | 'aggregator', token: TokenEntity) => ({
  strategyId: 'curve',
  via,
  inputs: [destLp],
  wantedOutputs: [token],
});
const symbols = (tokens: TokenEntity[]) => tokens.map(t => t.symbol);

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  pageOptions.deposit
    .mockReset()
    .mockResolvedValue([
      curveIn('direct', baseUsdc),
      curveIn('direct', baseNative),
      curveIn('aggregator', dai),
      curveIn('aggregator', baseWeth),
    ]);
  pageOptions.withdraw
    .mockReset()
    .mockResolvedValue([
      curveOut('direct', baseUsdc),
      curveOut('aggregator', dai),
      curveOut('aggregator', baseWeth),
    ]);
  srcOptions.deposit.mockReset().mockResolvedValue([curveIn('direct', baseUsdc)]);
  srcOptions.withdraw
    .mockReset()
    .mockResolvedValue([curveOut('direct', baseUsdc), curveOut('direct', baseNative)]);
  enumerate.mockReset().mockResolvedValue([{ vaultId: 'src', chainId: 'base' }]);
  enumerateDst.mockReset().mockResolvedValue([{ vaultId: 'other', chainId: 'base' }]);
});

describe('VaultToVaultSingleTokenStrategy deposit options', () => {
  it('adds a route through a token both vaults handle without a swap', async () => {
    const options = await strategy.fetchDepositOptions();

    expect(symbols(options.map(o => o.routingToken))).toEqual(['WETH', 'USDC']);
  });

  it('puts every route from one source vault in one selection, so the best quote wins', async () => {
    const options = await strategy.fetchDepositOptions();

    expect(new Set(options.map(o => o.selectionId)).size).toBe(1);
    expect(new Set(options.map(o => o.id)).size).toBe(2);
  });

  it('skips a direct token the source only reaches through an aggregator', async () => {
    srcOptions.withdraw.mockResolvedValue([curveOut('aggregator', baseUsdc)]);

    const options = await strategy.fetchDepositOptions();

    expect(symbols(options.map(o => o.routingToken))).toEqual(['WETH']);
  });

  it('skips a token the source pays out directly but the destination only takes via an aggregator', async () => {
    srcOptions.withdraw.mockResolvedValue([curveOut('direct', dai)]);

    const options = await strategy.fetchDepositOptions();

    expect(symbols(options.map(o => o.routingToken))).toEqual(['WETH']);
  });

  it('does not repeat the chain routing token as a shared route', async () => {
    pageOptions.deposit.mockResolvedValue([curveIn('direct', baseWeth)]);
    srcOptions.withdraw.mockResolvedValue([curveOut('direct', baseWeth)]);

    const options = await strategy.fetchDepositOptions();

    expect(symbols(options.map(o => o.routingToken))).toEqual(['WETH']);
  });

  it('skips the routing token when the vault cannot take it', async () => {
    pageOptions.deposit.mockResolvedValue([curveIn('direct', baseUsdc)]);

    const options = await strategy.fetchDepositOptions();

    expect(symbols(options.map(o => o.routingToken))).toEqual(['USDC']);
  });

  it('never routes through the native coin', async () => {
    const options = await strategy.fetchDepositOptions();

    expect(options.some(o => o.routingToken.address === 'native')).toBe(false);
  });
});

describe('VaultToVaultSingleTokenStrategy withdraw options', () => {
  it('routes through the tokens the vault pays out directly, in one selection per destination', async () => {
    const options = await strategy.fetchWithdrawOptions();

    expect(enumerateDst.mock.calls.map(call => (call[2] as TokenEntity).symbol)).toEqual([
      'WETH',
      'USDC',
    ]);
    expect(new Set(options.map(o => o.selectionId)).size).toBe(1);
    expect(new Set(options.map(o => o.id)).size).toBe(2);
  });

  it('skips a shared token the destination only takes via an aggregator', async () => {
    srcOptions.deposit.mockResolvedValue([curveIn('aggregator', baseUsdc)]);

    const options = await strategy.fetchWithdrawOptions();

    expect(symbols(options.map(o => o.routingToken))).toEqual(['WETH']);
  });
});

describe('VaultToVaultSingleTokenStrategy quote', () => {
  it('quotes swapless options only on shared-token routes', async () => {
    const fetchQuote = vi
      .spyOn(VaultSourceHandler.prototype, 'fetchQuote')
      .mockRejectedValue(new Error('stop'));
    const input = { token: srcShare, amount: new BigNumber(1), max: false };

    for (const option of await strategy.fetchDepositOptions()) {
      await strategy.fetchDepositQuote([input], option).catch(() => undefined);
    }

    expect(
      fetchQuote.mock.calls.map(([, ctx]) => [ctx.outputToken.symbol, ctx.swaplessOnly])
    ).toEqual([
      ['WETH', false],
      ['USDC', true],
    ]);
  });
});
