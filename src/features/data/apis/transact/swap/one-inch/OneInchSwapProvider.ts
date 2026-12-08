import { decodeFunctionData, type Hex } from 'viem';
import { OneInchAggregationRouterV6Abi } from '../../../../../../config/abi/OneInchAggregationRouterV6Abi.ts';
import { EEEE_ADDRESS } from '../../../../../../helpers/addresses.ts';
import { fromWei, toWeiString } from '../../../../../../helpers/big-number.ts';
import type { ChainEntity } from '../../../../entities/chain.ts';
import type { TokenEntity } from '../../../../entities/token.ts';
import { isTokenNative } from '../../../../entities/token.ts';
import type { VaultEntity } from '../../../../entities/vault.ts';
import { selectAllChainIds, selectChainById } from '../../../../selectors/chains.ts';
import { selectSupportedSwapTokensForChainAggregatorHavingPrice } from '../../../../selectors/tokens.ts';
import { selectSwapAggregatorForChainType } from '../../../../selectors/zap.ts';
import type { BeefyState } from '../../../../store/types.ts';
import type { OneInchSwapConfig } from '../../../config-types.ts';
import { getOneInchApi } from '../../../instances.ts';
import { slipBy } from '../../helpers/amounts.ts';
import type {
  ISwapProvider,
  QuoteRequest,
  QuoteResponse,
  SwapRequest,
  SwapResponse,
} from '../ISwapProvider.ts';

export class OneInchSwapProvider implements ISwapProvider {
  getId(): string {
    return 'one-inch';
  }

  protected getTokenAddress(token: TokenEntity): string {
    return isTokenNative(token) ? EEEE_ADDRESS : token.address;
  }

  protected getConfigForChain(
    chainId: ChainEntity['id'],
    state: BeefyState
  ): OneInchSwapConfig | undefined {
    return selectSwapAggregatorForChainType<OneInchSwapConfig['type']>(state, chainId, 'one-inch');
  }

  async fetchQuote(request: QuoteRequest, state: BeefyState): Promise<QuoteResponse> {
    const chain = selectChainById(state, request.fromToken.chainId);
    const config = this.getConfigForChain(chain.id, state);
    if (!config) {
      throw new Error(`No one-inch aggregator config found for chain ${chain.id}`);
    }

    const api = await getOneInchApi(chain);
    const quote = await api.getQuote({
      src: this.getTokenAddress(request.fromToken),
      dst: this.getTokenAddress(request.toToken),
      amount: toWeiString(request.fromAmount, request.fromToken.decimals),
      ...(config.excludedSources?.length
        ? { excludedProtocols: config.excludedSources.join(',') }
        : {}),
      ...(request.options?.excludeRfq ? { excludePMMs: true } : {}),
    });

    return {
      providerId: this.getId(),
      fromToken: request.fromToken,
      fromAmount: request.fromAmount,
      toToken: request.toToken,
      toAmount: fromWei(quote.dstAmount, request.toToken.decimals),
      fee: quote.extra.fee,
    };
  }

  async fetchSwap(request: SwapRequest, state: BeefyState): Promise<SwapResponse> {
    const { quote, fromAddress, slippage, options } = request;
    const chain = selectChainById(state, quote.fromToken.chainId);
    const config = this.getConfigForChain(chain.id, state);
    if (!config) {
      throw new Error(`No one-inch aggregator config found for chain ${chain.id}`);
    }

    // 1inch re-quotes on /swap, so ask for the min amount based on original quote rather than slippage%
    const minReturn = slipBy(quote.toAmount, slippage, quote.toToken.decimals);
    const api = await getOneInchApi(chain);
    const swap = await api.getSwap({
      from: fromAddress,
      src: this.getTokenAddress(quote.fromToken),
      dst: this.getTokenAddress(quote.toToken),
      amount: toWeiString(quote.fromAmount, quote.fromToken.decimals),
      minReturn: toWeiString(minReturn, quote.toToken.decimals),
      disableEstimate: true,
      origin: fromAddress,
      // compatibility wraps order fills in swap(); with excludeRfq they must still fail to decode
      ...(options?.excludeRfq ? { excludePMMs: true } : { compatibility: true }),
      ...(config.excludedSources?.length
        ? { excludedProtocols: config.excludedSources.join(',') }
        : {}),
    });

    const toAmountMin = fromWei(
      decodeMinReturn(swap.tx.data as Hex).toString(10),
      quote.toToken.decimals
    );
    if (toAmountMin.lt(minReturn)) {
      throw new Error(
        `one-inch swap minimum ${toAmountMin.toString(10)} is below the requested ${minReturn.toString(10)}`
      );
    }

    return {
      providerId: this.getId(),
      fromToken: quote.fromToken,
      fromAmount: quote.fromAmount,
      toToken: quote.toToken,
      toAmount: fromWei(swap.dstAmount, quote.toToken.decimals),
      toAmountMin,
      tx: {
        fromAddress: swap.tx.from,
        toAddress: swap.tx.to,
        data: swap.tx.data,
        value: swap.tx.value,
        inputPosition: -1, // not supported
      },
      fee: quote.fee,
    };
  }

  async getSupportedTokens(
    vaultId: VaultEntity['id'] | undefined,
    chainId: ChainEntity['id'],
    state: BeefyState
  ): Promise<TokenEntity[]> {
    const config = this.getConfigForChain(chainId, state);
    if (!config) {
      return [];
    }

    if (vaultId && config.blockedVaults.includes(vaultId)) {
      return [];
    }

    const possibleTokens = selectSupportedSwapTokensForChainAggregatorHavingPrice(
      state,
      chainId,
      'one-inch'
    );
    return config.blockedTokens.length
      ? possibleTokens.filter(token => !config.blockedTokens.includes(token.id))
      : possibleTokens;
  }

  async getSupportedChains(state: BeefyState): Promise<ChainEntity['id'][]> {
    return selectAllChainIds(state).filter(chainId => !!this.getConfigForChain(chainId, state));
  }
}

/** 1inch answers with `swap`, an `unoswap` variant (single-pool routes) or a Clipper RFQ swap */
function decodeMinReturn(data: Hex): bigint {
  const { functionName, args } = decodeFunctionData({ abi: OneInchAggregationRouterV6Abi, data });
  if (functionName === 'swap') {
    return args[1].minReturnAmount;
  }
  const fn = OneInchAggregationRouterV6Abi.find(item => item.name === functionName)!;
  const argName = fn.name.startsWith('clipper') ? 'outputAmount' : 'minReturn';
  const value = args[fn.inputs.findIndex(input => input.name === argName)];
  if (typeof value !== 'bigint') {
    throw new Error(`one-inch ${functionName}: no ${argName} in calldata`);
  }
  return value;
}
