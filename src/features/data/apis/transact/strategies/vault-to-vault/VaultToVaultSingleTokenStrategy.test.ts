import type BigNumber from 'bignumber.js';
import type { Namespace, TFunction } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenErc20 } from '../../../../entities/token.ts';
import { TransactMode } from '../../../../reducers/wallet/transact-types.ts';
import type * as FeeHelpers from '../../helpers/fee.ts';
import type * as QuoteHelpers from '../../helpers/quotes.ts';
import { baseUsdc, baseWeth, bn, makeState } from '../../helpers/same-balance.test-helper.ts';
import type {
  TokenAmount,
  VaultToVaultSingleTokenDepositOption,
  VaultToVaultSingleTokenWithdrawOption,
} from '../../transact-types.ts';
import { QuoteCowcentratedNotCalmError } from '../error.ts';
import type { ZapTransactHelpers } from '../IStrategy.ts';
import { VaultToVaultSingleTokenStrategy } from './VaultToVaultSingleTokenStrategy.ts';

const { src, dest, fee, zapExecuteOrder } = vi.hoisted(() => ({
  src: { fetchQuote: vi.fn(), fetchZapSteps: vi.fn() },
  dest: { fetchQuote: vi.fn(), fetchZapSteps: vi.fn() },
  fee: { resolveZapFee: vi.fn() },
  zapExecuteOrder: vi.fn(),
}));

vi.mock('../../../../actions/wallet/zap.ts', () => ({ zapExecuteOrder }));

vi.mock('../../handlers/vault/VaultSourceHandler.ts', () => ({
  VaultSourceHandler: vi.fn(function VaultSourceHandler() {
    return src;
  }),
}));
vi.mock('../../handlers/vault/VaultDestHandler.ts', () => ({
  VaultDestHandler: vi.fn(function VaultDestHandler() {
    return dest;
  }),
}));
vi.mock('../../helpers/fee.ts', async importOriginal => ({
  ...(await importOriginal<typeof FeeHelpers>()),
  optionFeeEndpoints: () => ({}),
  resolveZapFee: fee.resolveZapFee,
}));
// price the 10 shares as 10 WETH so the impact math is easy to read
vi.mock('../../helpers/quotes.ts', async importOriginal => ({
  ...(await importOriginal<typeof QuoteHelpers>()),
  convertVaultShareToDepositTokenAmount: (_state: unknown, _id: string, amount: BigNumber) => ({
    token: baseWeth,
    amount,
  }),
}));

const state = makeState({ ui: { transact: { swapSlippage: 0.01 } } });
Object.assign(state.entities.tokens, {
  prices: { byOracleId: { WETH: bn('1'), USDC: bn('1') } },
});

const helpers = {
  vault: { id: 'dest', chainId: 'base' },
  getState: () => state,
} as unknown as ZapTransactHelpers;
const option = {
  id: 'v2v',
  mode: TransactMode.Deposit,
  srcVaultId: 'src',
  destVaultId: 'dest',
  routingTokens: [baseWeth],
} as unknown as VaultToVaultSingleTokenDepositOption;
const strategy = new VaultToVaultSingleTokenStrategy(
  { strategyId: 'vault-to-vault-single-token' },
  helpers
);

beforeEach(() => {
  // the source withdraws to exactly 10 WETH; the dest deposits whatever it is quoted 1:1 (no real loss)
  src.fetchQuote.mockReset().mockResolvedValue({
    outputAmount: bn('10'),
    returned: [],
    sourceSteps: [],
    allowances: [],
    slippageAppliesToOutput: true,
  });
  dest.fetchQuote.mockReset().mockImplementation(async (amount: BigNumber) => ({
    outputs: [{ token: baseWeth, amount }],
    returned: [],
    destSteps: [],
  }));
  // 5 bps zap fee
  fee.resolveZapFee.mockReset().mockReturnValue({ step: { type: 'fee', netAmount: bn('9.995') } });
});

const quote = () =>
  strategy.fetchDepositQuote([{ token: baseWeth, amount: bn('10'), max: false }], option);

describe('VaultToVaultSingleTokenStrategy quote', () => {
  it('counts the slippage buffer as returned, so impact is only the real loss (the fee)', async () => {
    const q = await quote();

    // dest quoted on the 1% slippage floor of the post-fee amount
    expect(dest.fetchQuote).toHaveBeenCalledWith(bn('9.89505'), expect.anything());
    expect(q.returned).toEqual([{ token: baseWeth, amount: bn('0.09995') }]);
    expect(q.steps.at(-1)).toEqual({ type: 'unused', outputs: q.returned });
    // 10 in, 9.89505 deposited + 0.09995 back: only the 0.05% fee is lost (was ~1.05% before)
    expect(q.priceImpact).toBeCloseTo(0.0005, 10);
  });

  it('adds nothing when the source amount is not slipped', async () => {
    src.fetchQuote.mockResolvedValue({
      outputAmount: bn('10'),
      returned: [],
      sourceSteps: [],
      allowances: [],
      slippageAppliesToOutput: false,
    });

    const q = await quote();

    expect(dest.fetchQuote).toHaveBeenCalledWith(bn('9.995'), expect.anything());
    expect(q.returned).toEqual([]);
    expect(q.steps.some(step => step.type === 'unused')).toBe(false);
    expect(q.priceImpact).toBeCloseTo(0.0005, 10);
  });

  it('merges the buffer with routing-token dust the handlers already return', async () => {
    const srcDust: TokenAmount = { token: baseWeth, amount: bn('0.001') };
    src.fetchQuote.mockResolvedValue({
      outputAmount: bn('10'),
      returned: [srcDust],
      sourceSteps: [],
      allowances: [],
      slippageAppliesToOutput: true,
    });

    const q = await quote();

    expect(q.returned).toEqual([{ token: baseWeth, amount: bn('0.10095') }]);
  });
});

describe('VaultToVaultSingleTokenStrategy boost', () => {
  const input = { token: baseWeth, amount: bn('10'), max: false };

  it('stakes into the page vault boost on the destination leg of a deposit only', async () => {
    await strategy.fetchDepositQuote([input], { ...option, boostId: 'moo_dest-boost' });

    expect(src.fetchQuote.mock.calls[0][1]).toMatchObject({ boostId: undefined });
    expect(dest.fetchQuote.mock.calls[0][1]).toMatchObject({ boostId: 'moo_dest-boost' });
  });

  it('unstakes from the page vault boost on the source leg of a withdraw only', async () => {
    const withdraw = {
      ...option,
      mode: TransactMode.Withdraw,
      srcVaultId: 'dest',
      destVaultId: 'src',
      boostId: 'moo_dest-boost',
    } as unknown as VaultToVaultSingleTokenWithdrawOption;

    await strategy.fetchWithdrawQuote([input], withdraw);

    expect(src.fetchQuote.mock.calls[0][1]).toMatchObject({ boostId: 'moo_dest-boost' });
    expect(dest.fetchQuote.mock.calls[0][1]).toMatchObject({ boostId: undefined });
  });
});

describe('VaultToVaultSingleTokenStrategy routing token', () => {
  const input = { token: baseWeth, amount: bn('10'), max: false };
  const viaUsdcOrWeth = { ...option, routingTokens: [baseUsdc, baseWeth] };
  const quotedVia = () =>
    src.fetchQuote.mock.calls.map(([, ctx]) => (ctx as { outputToken: TokenErc20 }).outputToken);
  // shares the destination returns per token it is handed, by which token that is
  const destReturns = (rate: (token: TokenErc20) => number) =>
    dest.fetchQuote.mockImplementation(
      async (amount: BigNumber, ctx: { inputToken: TokenErc20 }) => ({
        outputs: [{ token: baseWeth, amount: amount.times(rate(ctx.inputToken)) }],
        returned: [],
        destSteps: [],
      })
    );
  const sourceFailsVia = (failure: (token: TokenErc20) => unknown) =>
    src.fetchQuote.mockImplementation(async (_input: unknown, ctx: { outputToken: TokenErc20 }) => {
      const error = failure(ctx.outputToken);
      if (error) throw error;
      return {
        outputAmount: bn('10'),
        returned: [],
        sourceSteps: [],
        allowances: [],
        slippageAppliesToOutput: true,
      };
    });

  it('quotes every routing token and pins the one with the best destination output', async () => {
    destReturns(token => (token === baseUsdc ? 2 : 1));

    const q = await strategy.fetchDepositQuote([input], viaUsdcOrWeth);

    expect(quotedVia()).toEqual([baseUsdc, baseWeth]);
    expect(q.option.routingTokens).toEqual([baseUsdc]);
    expect(q.option.id).toBe(viaUsdcOrWeth.id);
    // the discovery option still lists every candidate for the next refresh
    expect(viaUsdcOrWeth.routingTokens).toEqual([baseUsdc, baseWeth]);
  });

  it('keeps the chain token when it gives more than the pair token', async () => {
    destReturns(token => (token === baseWeth ? 2 : 1));

    const q = await strategy.fetchDepositQuote([input], viaUsdcOrWeth);

    expect(q.option.routingTokens).toEqual([baseWeth]);
  });

  it('re-quotes only the pinned token, as the confirm step does with the quote option', async () => {
    destReturns(token => (token === baseUsdc ? 2 : 1));
    const q = await strategy.fetchDepositQuote([input], viaUsdcOrWeth);
    src.fetchQuote.mockClear();
    destReturns(token => (token === baseWeth ? 2 : 1));

    const requote = await strategy.fetchDepositQuote([input], q.option);

    expect(quotedVia()).toEqual([baseUsdc]);
    expect(requote.option.routingTokens).toEqual([baseUsdc]);
  });

  it('uses the token that can be quoted when the other cannot', async () => {
    sourceFailsVia(token => token === baseUsdc && new Error('no route'));

    const q = await strategy.fetchDepositQuote([input], viaUsdcOrWeth);

    expect(q.option.routingTokens).toEqual([baseWeth]);
  });

  it('treats a route that returns nothing as failed', async () => {
    destReturns(token => (token === baseUsdc ? 0 : 1));

    const q = await strategy.fetchDepositQuote([input], viaUsdcOrWeth);

    expect(q.option.routingTokens).toEqual([baseWeth]);
  });

  it('fails when every route returns nothing or an invalid amount', async () => {
    destReturns(token => (token === baseUsdc ? 0 : Number.NaN));

    await expect(strategy.fetchDepositQuote([input], viaUsdcOrWeth)).rejects.toThrow(
      'quoted no output'
    );
  });

  it('surfaces the typed error when no route can be quoted', async () => {
    const typed = new QuoteCowcentratedNotCalmError('deposit');
    sourceFailsVia(token => (token === baseWeth ? typed : new Error('no route')));

    await expect(strategy.fetchDepositQuote([input], viaUsdcOrWeth)).rejects.toBe(typed);
  });
});

describe('VaultToVaultSingleTokenStrategy step', () => {
  const input = { token: baseWeth, amount: bn('10'), max: false };
  const t = ((key: string) => key) as unknown as TFunction<Namespace>;
  const feeRecipient = '0x000000000000000000000000000000000000fee5';

  beforeEach(() => {
    const handlerQuote = (token: TokenErc20) => ({
      outputAmount: bn('10'),
      returned: [],
      sourceSteps: [],
      allowances: [],
      dustTokens: [],
      slippageAppliesToOutput: true,
      state: { token },
    });
    src.fetchQuote.mockImplementation(async (_input: unknown, ctx: { outputToken: TokenErc20 }) => {
      if (ctx.outputToken === baseUsdc) throw new Error('no route');
      return handlerQuote(ctx.outputToken);
    });
    dest.fetchQuote.mockImplementation(async (amount: BigNumber) => ({
      outputs: [{ token: baseWeth, amount }],
      returned: [],
      destSteps: [],
      dustTokens: [],
    }));
    fee.resolveZapFee.mockReturnValue({
      step: { type: 'fee', netAmount: bn('9.995'), recipient: feeRecipient, bps: 5 },
    });
    src.fetchZapSteps
      .mockReset()
      .mockImplementation(async (_quote: unknown, ctx: { outputToken: TokenErc20 }) => ({
        zapSteps: [],
        orderInputs: [],
        orderOutputs: [{ token: ctx.outputToken.address, minOutputAmount: '10000000000000000000' }],
      }));
    dest.fetchZapSteps
      .mockReset()
      .mockResolvedValue({ zapSteps: [], orderOutputs: [], expectedTokens: [] });
    zapExecuteOrder.mockReset();
  });

  it('builds both legs and the fee transfer on the pinned token, not the first one listed', async () => {
    const q = await strategy.fetchDepositQuote([input], {
      ...option,
      routingTokens: [baseUsdc, baseWeth],
    });

    await strategy.fetchDepositStep(q, t);

    expect(src.fetchZapSteps.mock.calls[0][1]).toMatchObject({ outputToken: baseWeth });
    expect(dest.fetchZapSteps.mock.calls[0][1]).toMatchObject({ inputToken: baseWeth });
    const [, zapRequest] = zapExecuteOrder.mock.calls[0];
    expect(zapRequest.steps).toHaveLength(1);
    expect(zapRequest.steps[0].target).toBe(baseWeth.address);
  });

  it('refuses a quote whose option is not pinned to one token', async () => {
    const q = await strategy.fetchDepositQuote([input], option);
    const unpinned = { ...q, option: { ...q.option, routingTokens: [baseWeth, baseUsdc] } };

    await expect(strategy.fetchDepositStep(unpinned, t)).rejects.toThrow('Invalid token count');
  });
});
