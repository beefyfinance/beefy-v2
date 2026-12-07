import { encodeFunctionData, type Hex, zeroAddress, zeroHash } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OneInchAggregationRouterV6Abi } from '../../../../../../config/abi/OneInchAggregationRouterV6Abi.ts';
import { fromWei, toWeiString } from '../../../../../../helpers/big-number.ts';
import type { BeefyState } from '../../../../store/types.ts';
import { slipBy } from '../../helpers/amounts.ts';
import { baseUsdc, baseWeth } from '../../helpers/same-balance.test-helper.ts';
import type { SwapOptions } from '../ISwapProvider.ts';
import { SwapAggregator } from '../SwapAggregator.ts';
import { OneInchSwapProvider } from './OneInchSwapProvider.ts';

const { getQuote, getSwap } = vi.hoisted(() => ({ getQuote: vi.fn(), getSwap: vi.fn() }));
vi.mock('../../../instances.ts', () => ({ getOneInchApi: async () => ({ getQuote, getSwap }) }));

const ROUTER = '0x111111125421ca6dc452d289314280a0f8842a65';
const SLIPPAGE = 0.01;

const state = {
  entities: {
    chains: { byId: { base: { id: 'base' } } },
    zaps: {
      aggregators: {
        byChainId: { base: { byType: { 'one-inch': 'one-inch-base' } } },
        byId: {
          'one-inch-base': { type: 'one-inch', chainId: 'base', excludedSources: ['SOURCE_A'] },
        },
      },
    },
  },
} as unknown as BeefyState;

const quote = {
  providerId: 'one-inch',
  fromToken: baseUsdc,
  fromAmount: fromWei('50000000', baseUsdc.decimals),
  toToken: baseWeth,
  toAmount: fromWei('32044959581342224384', baseWeth.decimals),
  fee: { value: 0 },
};
const minReturn = BigInt(
  toWeiString(slipBy(quote.toAmount, SLIPPAGE, baseWeth.decimals), baseWeth.decimals)
);

/** above the requested minimum, so it can only come from the calldata */
const calldataMin = minReturn + 1n;

function swapData(minReturnAmount: bigint): Hex {
  return encodeFunctionData({
    abi: OneInchAggregationRouterV6Abi,
    functionName: 'swap',
    args: [
      zeroAddress,
      {
        srcToken: baseUsdc.address as Hex,
        dstToken: baseWeth.address as Hex,
        srcReceiver: zeroAddress,
        dstReceiver: zeroAddress,
        amount: 50000000n,
        minReturnAmount,
        flags: 0n,
      },
      '0x',
    ],
  });
}

function fetchSwap(data: string, options?: SwapOptions) {
  getSwap.mockResolvedValue({
    dstAmount: '32044959581121345703',
    tx: { from: ROUTER, to: ROUTER, data, value: '0', gasPrice: '0', gas: '0' },
  });
  const aggregator = new SwapAggregator([new OneInchSwapProvider()]);
  return (options ? aggregator.withOptions(options) : aggregator).fetchSwap(
    'one-inch',
    { quote, fromAddress: ROUTER, slippage: SLIPPAGE },
    state
  );
}

describe('OneInchSwapProvider fetchSwap', () => {
  beforeEach(() => {
    getSwap.mockReset();
  });

  it('sends compatibility, the min return and the excluded sources', async () => {
    await fetchSwap(swapData(minReturn));
    expect(getSwap).toHaveBeenCalledWith(
      expect.objectContaining({
        compatibility: true,
        minReturn: minReturn.toString(),
        excludedProtocols: 'SOURCE_A',
      })
    );
    expect(getSwap.mock.calls[0][0]).not.toHaveProperty('excludePMMs');
  });

  it('asks to exclude RFQ instead of sending compatibility', async () => {
    await fetchSwap(swapData(minReturn), { excludeRfq: true });
    expect(getSwap.mock.calls[0][0]).toMatchObject({
      excludePMMs: true,
      excludedProtocols: 'SOURCE_A',
    });
    expect(getSwap.mock.calls[0][0]).not.toHaveProperty('compatibility');
  });

  it.each([
    ['swap', swapData(calldataMin)],
    [
      'unoswap',
      encodeFunctionData({
        abi: OneInchAggregationRouterV6Abi,
        functionName: 'unoswap',
        args: [0n, 50000000n, calldataMin, 0n],
      }),
    ],
    [
      'clipperSwap',
      encodeFunctionData({
        abi: OneInchAggregationRouterV6Abi,
        functionName: 'clipperSwap',
        args: [zeroAddress, 0n, zeroAddress, 50000000n, calldataMin, 0n, zeroHash, zeroHash],
      }),
    ],
  ])('reads the minimum from %s calldata', async (_, data) => {
    const swap = await fetchSwap(data);
    expect(toWeiString(swap.toAmountMin, baseWeth.decimals)).toBe(calldataMin.toString());
  });

  it('rejects a minimum below the requested one', async () => {
    await expect(fetchSwap(swapData(minReturn - 1n))).rejects.toThrow('is below the requested');
  });

  it.each([
    ['fillOrder', '0x9fda64bd'],
    ['fillContractOrderArgs', '0x56a75868'],
  ])('rejects %s calldata', async (_, data) => {
    await expect(fetchSwap(data)).rejects.toThrow('not found on ABI');
  });
});

describe('OneInchSwapProvider fetchQuote', () => {
  it('asks to exclude RFQ only when the option is set', async () => {
    getQuote.mockReset();
    getQuote.mockResolvedValue({ dstAmount: '1', extra: { fee: { value: 0 } } });
    const provider = new OneInchSwapProvider();
    vi.spyOn(provider, 'getSupportedChains').mockResolvedValue(['base']);
    vi.spyOn(provider, 'getSupportedTokens').mockResolvedValue([baseUsdc, baseWeth]);
    const aggregator = new SwapAggregator([provider]);
    const request = { fromToken: baseUsdc, fromAmount: quote.fromAmount, toToken: baseWeth };

    await aggregator.withOptions({ excludeRfq: true }).fetchQuotes(request, state);
    await aggregator.fetchQuotes(request, state);

    expect(getQuote.mock.calls[0][0]).toMatchObject({
      excludePMMs: true,
      excludedProtocols: 'SOURCE_A',
    });
    expect(getQuote.mock.calls[1][0]).not.toHaveProperty('excludePMMs');
  });
});
