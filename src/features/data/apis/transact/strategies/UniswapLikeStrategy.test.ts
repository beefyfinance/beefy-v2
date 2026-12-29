import type BigNumber from 'bignumber.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenErc20 } from '../../../entities/token.ts';
import type { BeefyState } from '../../../store/types.ts';
import {
  arcEurc,
  arcNative,
  arcUsdc,
  baseNative,
  baseUsdc,
  baseWeth,
  bn,
  depositRowTokens,
  erc20Token,
  expectRowTokens,
  makeState,
  withdrawRowTokens,
} from '../helpers/same-balance.test-helper.ts';
import type { QuoteRequest } from '../swap/ISwapProvider.ts';
import { SwapAggregator } from '../swap/SwapAggregator.ts';
import { WNativeSwapProvider } from '../swap/wnative/WNativeSwapProvider.ts';
import { SelectionOrder, type UniswapV2DepositOption } from '../transact-types.ts';
import type { ZapTransactHelpers } from './IStrategy.ts';
import { UniswapV2StrategyImpl } from './uniswap-v2/UniswapV2Strategy.ts';

const wnativeProvider = new WNativeSwapProvider();
const swapAggregator = new SwapAggregator([new WNativeSwapProvider()]);

const { pool, poolSupportsSwap } = vi.hoisted(() => ({
  pool: {
    getOptimalSwapAmount: vi.fn(),
    getAddLiquidityRatio: vi.fn(),
    swap: vi.fn(),
    addLiquidity: vi.fn(),
  },
  poolSupportsSwap: vi.fn(),
}));

vi.mock('../../amm/amm.ts', () => ({
  getUniswapLikePool: vi.fn(async () => pool),
  poolSupportsSwap,
}));

const arcLp = erc20Token(
  'arc',
  'USDC-EURC',
  'USDC-EURC',
  '0x00000000000000000000000000000000000000c1',
  18
);
const baseLp = erc20Token(
  'base',
  'WETH-USDC',
  'WETH-USDC',
  '0x00000000000000000000000000000000000000c2',
  18
);

function withLp(state: BeefyState, lp: TokenErc20) {
  const chainTokens = state.entities.tokens.byChainId[lp.chainId]!;
  chainTokens.byId[lp.id] = lp.address.toLowerCase();
  chainTokens.byAddress[lp.address.toLowerCase()] = lp;
}

const state = makeState();
withLp(state, arcLp);
withLp(state, baseLp);
Object.assign(state.entities.tokens, { prices: { byOracleId: {} } });
Object.assign(state.entities, {
  zaps: {
    ...state.entities.zaps,
    amms: { byId: { 'test-amm': { id: 'test-amm', type: 'uniswap-v2' } } },
  },
});

function makeStrategy(chainId: 'arc' | 'base', assetIds: [string, string], lp: TokenErc20) {
  const fetchQuotes = vi.fn();
  const helpers = {
    vault: {
      id: `${chainId}-lp`,
      type: 'standard',
      chainId,
      assetIds,
      depositTokenAddress: lp.address,
    },
    vaultType: { id: 'standard', depositToken: lp },
    zap: { manager: '0x000000000000000000000000000000000000beef', router: '0x01' },
    swapAggregator: {
      fetchQuotes,
      fetchTokenSupport: swapAggregator.fetchTokenSupport.bind(swapAggregator),
    },
    getState: () => state,
  } as unknown as ZapTransactHelpers;
  const strategy = new UniswapV2StrategyImpl(
    { strategyId: 'uniswap-v2', ammId: 'test-amm' },
    helpers
  );
  const option = {
    id: 'option',
    depositToken: lp,
    swapVia: 'pool',
  } as unknown as UniswapV2DepositOption;
  return { strategy, option, fetchQuotes };
}

beforeEach(() => {
  poolSupportsSwap.mockReset().mockReturnValue(true);
  pool.getOptimalSwapAmount
    .mockReset()
    .mockImplementation((amountIn: BigNumber) => amountIn.idiv(2));
  pool.swap
    .mockReset()
    .mockImplementation((amountIn: BigNumber) => ({ amountOut: amountIn.idiv(2) }));
  pool.addLiquidity.mockReset().mockReturnValue({
    liquidity: bn('1000000000000000000'),
    returnedA: bn('0'),
    returnedB: bn('0'),
  });
});

describe('UniswapLikeStrategy pool deposit quote', () => {
  it('floors a native input to the erc20 view decimals where balanceSharedWithWrapped and dp differ', async () => {
    const { strategy, option, fetchQuotes } = makeStrategy('arc', ['USDC', 'EURC'], arcLp);
    const input = { token: arcNative, amount: bn('10.0000005'), max: false };
    fetchQuotes.mockImplementation(async (request: QuoteRequest, state: BeefyState) => [
      await wnativeProvider.fetchQuote(request, state),
    ]);

    const quote = await strategy.fetchDepositQuote([input], option);

    // 10.0000005 floored to 6dp, in 6dp wei; before the fix this was 10000000500000000000
    expect(pool.getOptimalSwapAmount).toHaveBeenCalledWith(bn('10000000'), arcUsdc.address);
    // lpTokens sort USDC (0x3600...) before EURC (0xe0c0...), so USDC is amountA
    expect(pool.addLiquidity).toHaveBeenCalledWith(bn('5000000'), arcUsdc.address, bn('2500000'));
    expect(quote.inputs).toEqual([input]);
    // the native -> wnative step is call-less on a shared balance, but still moves the amount
    expect(fetchQuotes).toHaveBeenCalledTimes(1);
    expect(quote.steps.map(step => step.type)).toEqual(['swap', 'swap', 'build', 'deposit']);
    expect(quote.steps[0]).toMatchObject({ via: 'aggregator', providerId: 'wnative' });
    expect(quote.steps[0]).toHaveProperty('toAmount', bn('10'));
    expect(quote.steps[1]).toMatchObject({ via: 'pool', fromToken: arcUsdc, toToken: arcEurc });
    expect(quote.steps[1]).toHaveProperty('fromAmount', bn('5'));
    // the half left over is what the router holds in the erc20 view: no sub-6dp tail
    expect(quote.steps[2]).toMatchObject({
      type: 'build',
      inputs: [
        { token: arcUsdc, amount: bn('5') },
        { token: arcEurc, amount: bn('2.5') },
      ],
    });
  });

  it('leaves the erc20 view input unchanged where balanceSharedWithWrapped', async () => {
    const { strategy, option } = makeStrategy('arc', ['USDC', 'EURC'], arcLp);

    await strategy.fetchDepositQuote([{ token: arcUsdc, amount: bn('10'), max: false }], option);

    expect(pool.getOptimalSwapAmount).toHaveBeenCalledWith(bn('10000000'), arcUsdc.address);
  });

  it('still wraps a native input at its own decimals without balanceSharedWithWrapped', async () => {
    const { strategy, option, fetchQuotes } = makeStrategy('base', ['WETH', 'USDC'], baseLp);
    const amount = bn('1.5');
    fetchQuotes.mockResolvedValue([
      {
        providerId: 'wnative',
        fromToken: baseNative,
        fromAmount: amount,
        toToken: baseWeth,
        toAmount: amount,
        fee: { value: 0 },
      },
    ]);

    const quote = await strategy.fetchDepositQuote(
      [{ token: baseNative, amount, max: false }],
      option
    );

    expect(pool.getOptimalSwapAmount).toHaveBeenCalledWith(
      bn('1500000000000000000'),
      baseWeth.address
    );
    expect(fetchQuotes).toHaveBeenCalledTimes(1);
    expect(quote.steps.map(step => step.type)).toEqual(['swap', 'swap', 'build', 'deposit']);
    expect(quote.steps[0]).toMatchObject({ via: 'aggregator', providerId: 'wnative' });
  });
});

describe('UniswapLikeStrategy pool deposit quote returned', () => {
  it('reports the part of the swapped leg the pool could not pair as returned, not lost', async () => {
    const { strategy, option } = makeStrategy('base', ['WETH', 'USDC'], baseLp);
    // 10 USDC in: 5 swapped for 0.002 WETH, 5 kept as the USDC leg
    pool.swap.mockReturnValue({ amountOut: bn('2000000000000000') });
    // the WETH leg overshoots the post-swap pool ratio by 0.0001 WETH
    pool.addLiquidity.mockReturnValue({
      liquidity: bn('1000000000000000000'),
      returnedA: bn('100000000000000'),
      returnedB: bn('0'),
    });

    const quote = await strategy.fetchDepositQuote(
      [{ token: baseUsdc, amount: bn('10'), max: false }],
      option
    );

    // USDC is swapped in but WETH is token0, so the swapped-out WETH leg is amountA
    expect(pool.addLiquidity).toHaveBeenCalledWith(
      bn('2000000000000000'),
      baseWeth.address,
      bn('5000000')
    );
    expect(quote.returned).toEqual([{ token: baseWeth, amount: bn('0.0001') }]);
    expect(quote.steps.map(step => step.type)).toEqual(['swap', 'build', 'deposit', 'unused']);
    expect(quote.steps[3]).toEqual({ type: 'unused', outputs: quote.returned });
  });

  it('adds no returned or unused step when both legs pair exactly', async () => {
    const { strategy, option } = makeStrategy('base', ['WETH', 'USDC'], baseLp);

    const quote = await strategy.fetchDepositQuote(
      [{ token: baseUsdc, amount: bn('10'), max: false }],
      option
    );

    expect(quote.returned).toEqual([]);
    expect(quote.steps.map(step => step.type)).toEqual(['swap', 'build', 'deposit']);
  });
});

describe('UniswapLikeStrategy aggregator deposit quote', () => {
  it('reports the leg the pool could not pair as returned, not lost', async () => {
    const { strategy, option, fetchQuotes } = makeStrategy('base', ['WETH', 'USDC'], baseLp);
    const aggOption = { ...option, swapVia: 'aggregator', lpTokens: [baseWeth, baseUsdc] };
    // 10 USDC in: 5 swapped to WETH, 5 kept as the USDC leg
    pool.getAddLiquidityRatio.mockReturnValue({ a: bn('5000000'), b: bn('5000000') });
    fetchQuotes.mockResolvedValue([
      {
        providerId: 'kyber',
        fromToken: baseUsdc,
        fromAmount: bn('5'),
        toToken: baseWeth,
        toAmount: bn('0.002'),
        fee: { value: 0 },
      },
    ]);
    // the WETH leg overshoots the pool ratio by 0.0001 WETH
    pool.addLiquidity.mockReturnValue({
      liquidity: bn('1000000000000000000'),
      returnedA: bn('100000000000000'),
      returnedB: bn('0'),
    });

    const quote = await strategy.fetchDepositQuote(
      [{ token: baseUsdc, amount: bn('10'), max: false }],
      aggOption as never
    );

    expect(pool.addLiquidity).toHaveBeenCalledWith(
      bn('2000000000000000'),
      baseWeth.address,
      bn('5000000')
    );
    expect(quote.returned).toEqual([{ token: baseWeth, amount: bn('0.0001') }]);
    expect(quote.steps.map(step => step.type)).toEqual(['swap', 'build', 'deposit', 'unused']);
    expect(quote.steps[3]).toEqual({ type: 'unused', outputs: quote.returned });
  });

  it('maps returnedB to the second leg at its own decimals', async () => {
    const { strategy, option, fetchQuotes } = makeStrategy('base', ['WETH', 'USDC'], baseLp);
    const aggOption = { ...option, swapVia: 'aggregator', lpTokens: [baseWeth, baseUsdc] };
    pool.getAddLiquidityRatio.mockReturnValue({ a: bn('5000000'), b: bn('5000000') });
    fetchQuotes.mockResolvedValue([
      {
        providerId: 'kyber',
        fromToken: baseUsdc,
        fromAmount: bn('5'),
        toToken: baseWeth,
        toAmount: bn('0.002'),
        fee: { value: 0 },
      },
    ]);
    // the USDC leg (6 decimals) is the one left over: 0.25 USDC
    pool.addLiquidity.mockReturnValue({
      liquidity: bn('1000000000000000000'),
      returnedA: bn('0'),
      returnedB: bn('250000'),
    });

    const quote = await strategy.fetchDepositQuote(
      [{ token: baseUsdc, amount: bn('10'), max: false }],
      aggOption as never
    );

    expect(quote.returned).toEqual([{ token: baseUsdc, amount: bn('0.25') }]);
  });

  it('adds no returned or unused step when both legs pair exactly', async () => {
    const { strategy, option, fetchQuotes } = makeStrategy('base', ['WETH', 'USDC'], baseLp);
    const aggOption = { ...option, swapVia: 'aggregator', lpTokens: [baseWeth, baseUsdc] };
    pool.getAddLiquidityRatio.mockReturnValue({ a: bn('5000000'), b: bn('5000000') });
    fetchQuotes.mockResolvedValue([
      {
        providerId: 'kyber',
        fromToken: baseUsdc,
        fromAmount: bn('5'),
        toToken: baseWeth,
        toAmount: bn('0.002'),
        fee: { value: 0 },
      },
    ]);

    const quote = await strategy.fetchDepositQuote(
      [{ token: baseUsdc, amount: bn('10'), max: false }],
      aggOption as never
    );

    expect(quote.returned).toEqual([]);
    expect(quote.steps.map(step => step.type)).toEqual(['swap', 'build', 'deposit']);
  });
});

describe('UniswapLikeStrategy option lists where balanceSharedWithWrapped', () => {
  it('does not add the native view beside the pool erc20 for deposit', async () => {
    const { strategy } = makeStrategy('arc', ['USDC', 'EURC'], arcLp);

    const rows = depositRowTokens(await strategy.fetchDepositOptions());

    expectRowTokens(rows, [arcUsdc, arcEurc]);
  });

  it('does not add the native view beside the pool erc20 for withdraw', async () => {
    const { strategy } = makeStrategy('arc', ['USDC', 'EURC'], arcLp);

    const rows = withdrawRowTokens(await strategy.fetchWithdrawOptions());

    expectRowTokens(rows, [arcUsdc, arcEurc]);
  });
});

describe('UniswapLikeStrategy option lists where native and wnative are separate balances', () => {
  it('still adds native beside the pool wnative, they are not the same funds', async () => {
    const { strategy } = makeStrategy('base', ['WETH', 'USDC'], baseLp);

    const rows = depositRowTokens(await strategy.fetchDepositOptions());

    expectRowTokens(rows, [baseNative, baseWeth, baseUsdc]);
  });
});

describe('UniswapLikeStrategy option lists where the pool cannot swap', () => {
  function makeStrategyWithAggregator() {
    const made = makeStrategy('base', ['WETH', 'USDC'], baseLp);
    // the aggregator can reach both pool tokens from USDC and WETH
    Object.assign(made.strategy.getHelpers().swapAggregator, {
      fetchTokenSupport: vi.fn(async () => ({
        any: [baseUsdc, baseWeth],
        tokens: [
          [baseUsdc, baseWeth],
          [baseUsdc, baseWeth],
        ],
      })),
    });
    return made;
  }

  it('offers pool routes when the pool supports swaps', async () => {
    const { strategy } = makeStrategyWithAggregator();

    const deposit = await strategy.fetchDepositOptions();
    const withdraw = await strategy.fetchWithdrawOptions();

    expect(deposit.some(option => option.swapVia === 'pool')).toBe(true);
    expect(withdraw.some(option => 'swapVia' in option && option.swapVia === 'pool')).toBe(true);
  });

  it('offers only aggregator routes when the pool does not support swaps', async () => {
    poolSupportsSwap.mockReturnValue(false);
    const { strategy } = makeStrategyWithAggregator();

    const deposit = await strategy.fetchDepositOptions();
    const withdraw = await strategy.fetchWithdrawOptions();

    expect(deposit.length).toBeGreaterThan(0);
    expect(deposit.every(option => option.swapVia === 'aggregator')).toBe(true);
    expect(
      withdraw.every(option => !('swapVia' in option) || option.swapVia === 'aggregator')
    ).toBe(true);
  });

  it('still ranks pool tokens first when only aggregator routes are offered', async () => {
    poolSupportsSwap.mockReturnValue(false);
    const { strategy } = makeStrategyWithAggregator();

    const deposit = await strategy.fetchDepositOptions();
    const weth = deposit.find(option => option.inputs[0].id === baseWeth.id);

    expect(weth?.selectionOrder).toBe(SelectionOrder.TokenOfPool);
  });
});

describe('UniswapLikeStrategy route eligibility for pool tokens', () => {
  function makeStrategyWithPairCheck(reachable: boolean) {
    const made = makeStrategy('base', ['WETH', 'USDC'], baseLp);
    Object.assign(made.strategy.getHelpers().swapAggregator, {
      canSwapTokenPair: vi.fn(async () => reachable),
    });
    return made;
  }

  it('accepts a pool token when the pool can swap it, whatever the aggregator says', async () => {
    const { strategy } = makeStrategyWithPairCheck(false);

    expect(await strategy.canAcceptTokenAsDeposit(baseWeth)).toBe(true);
    expect(await strategy.canEmitTokenAsWithdraw(baseWeth)).toBe(true);
  });

  it('rejects a pool token when the pool cannot swap and the aggregator cannot reach the other side', async () => {
    poolSupportsSwap.mockReturnValue(false);
    const { strategy } = makeStrategyWithPairCheck(false);

    expect(await strategy.canAcceptTokenAsDeposit(baseWeth)).toBe(false);
    expect(await strategy.canEmitTokenAsWithdraw(baseWeth)).toBe(false);
  });

  it('accepts a pool token when the pool cannot swap but the aggregator can reach the other side', async () => {
    poolSupportsSwap.mockReturnValue(false);
    const { strategy } = makeStrategyWithPairCheck(true);

    expect(await strategy.canAcceptTokenAsDeposit(baseWeth)).toBe(true);
    expect(await strategy.canEmitTokenAsWithdraw(baseWeth)).toBe(true);
  });
});

describe('UniswapLikeStrategy routing tokens', () => {
  it('declares the pool tokens, with native as its wrapped token', () => {
    const { strategy } = makeStrategy('base', ['ETH', 'USDC'], baseLp);

    expect(strategy.getRoutingTokens()).toEqual([baseWeth, baseUsdc]);
  });
});
