import { encodeFunctionData, type Hex, zeroAddress, zeroHash } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OneInchAggregationRouterV6Abi } from '../../../../../../config/abi/OneInchAggregationRouterV6Abi.ts';
import { fromWei, toWeiString } from '../../../../../../helpers/big-number.ts';
import type { TokenEntity } from '../../../../entities/token.ts';
import type { BeefyState } from '../../../../store/types.ts';
import { slipBy } from '../../helpers/amounts.ts';
import type { SwapOptions } from '../ISwapProvider.ts';
import { SwapAggregator } from '../SwapAggregator.ts';
import { OneInchSwapProvider } from './OneInchSwapProvider.ts';

const { getSwap } = vi.hoisted(() => ({ getSwap: vi.fn() }));
vi.mock('../../../instances.ts', () => ({ getOneInchApi: async () => ({ getSwap }) }));

const CHAIN = 'base';
const ROUTER = '0x111111125421ca6dc452d289314280a0f8842a65';
const SLIPPAGE = 0.01;

function erc20(address: string, decimals: number): TokenEntity {
  return { type: 'erc20', id: address, chainId: CHAIN, address, decimals } as TokenEntity;
}

const fromToken = erc20('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 6);
const toToken = erc20('0xBAa5CC21fd487B8Fcc2F632f3F4E8D37262a0842', 18);

const state = {
  entities: {
    chains: { byId: { [CHAIN]: { id: CHAIN } } },
    zaps: {
      aggregators: {
        byChainId: { [CHAIN]: { byType: { 'one-inch': 'one-inch-base' } } },
        byId: {
          'one-inch-base': { type: 'one-inch', chainId: CHAIN, excludedSources: ['SOURCE_A'] },
        },
      },
    },
  },
} as unknown as BeefyState;

const quote = {
  providerId: 'one-inch',
  fromToken,
  fromAmount: fromWei('50000000', fromToken.decimals),
  toToken,
  toAmount: fromWei('32044959581342224384', toToken.decimals),
  fee: { value: 0 },
};
const minReturn = BigInt(
  toWeiString(slipBy(quote.toAmount, SLIPPAGE, toToken.decimals), toToken.decimals)
);

/** above the requested minimum, so it can only come from the calldata */
const calldataMin = minReturn + 1n;

/** real responses, where one market maker fills the whole swap: no minimum in the calldata */
const fillOrderData =
  '0x9fda64bd000000000000000000000000000000000000000027a477a8dd3da582d0df162e0000000000000000000000004446adc0b8136ffc55ddb7a488ba5509ace2a5ef0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000baa5cc21fd487b8fcc2f632f3f4e8d37262a0842000000000000000000000000833589fcd6edb6e08f4c7c32d4f71b54bda02913000000000000000000000000000000000000000000000001bcb690f5227cf8a70000000000000000000000000000000000000000000000000000000002faf0800000000000000000000000000000ebe0fa006b0ff35a9ebaa5968291a2ec6a639db688c1a36e73fad6c97cf4969b4b380ad9d7d9bebe580be7ddb003f39cf0a863f2609720d230cebf3cdf15b87ba89feeee9bd45dd7bf18ea23704aba0d36700000000000000000000000000000000000000000000000000000000002faf0802000000000000000000000000000000000000000000000000000000000000000a861f365';
const fillContractOrderArgsData =
  '0x56a75868f8459c37265932cfbc2f9e431439de1b44fe1b5bc52ba5ef71d4c293b3fa1e86000000000000000000000000bee3211ab312a8d065c4fef0247448e17a8da0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000514910771af9ca656af840dff83e8264ecf986ca000000000000000000000000a0b86991c6218b36c1d19d4a2e9eb0ce3606eb480000000000000000000000000000000000000000000000004dfe66792eb753400000000000000000000000000000000000000000000000000000000002faf08002000000000000000000000000000e96ec006b0ff3921e912f589462c3a00d1f00000000000000000000000000000000000000000000000000000000000001800000000000000000000000000000000000000000000000000000000002faf080200000d40000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000041b2fcb1a4528c2655050a3007ec7f97af0b4ba1339b700dfdd32bff146c7dbcf131a39c5b92790467a4041daf52446a6bf3d972dcaaa32e4392402deb89f70c3f1c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000d4000000b4000000b4000000b4000000b4000000b4000000b40000000000000000a2a5da727a880592567832910b77e8b327a7f77b000000000000000000000000000000000000000000000000000000006b0ff3920000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000a861f365';

function swapData(minReturnAmount: bigint): Hex {
  return encodeFunctionData({
    abi: OneInchAggregationRouterV6Abi,
    functionName: 'swap',
    args: [
      zeroAddress,
      {
        srcToken: fromToken.address as Hex,
        dstToken: toToken.address as Hex,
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
  });

  it('omits compatibility when RFQ is excluded', async () => {
    await fetchSwap(swapData(minReturn), { excludeRfq: true });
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
    expect(toWeiString(swap.toAmountMin, toToken.decimals)).toBe(calldataMin.toString());
  });

  it('rejects a minimum below the requested one', async () => {
    await expect(fetchSwap(swapData(minReturn - 1n))).rejects.toThrow('is below the requested');
  });

  it.each([
    ['fillOrder', fillOrderData],
    ['fillContractOrderArgs', fillContractOrderArgsData],
  ])('rejects %s calldata', async (_, data) => {
    await expect(fetchSwap(data)).rejects.toThrow('not found on ABI');
  });
});
