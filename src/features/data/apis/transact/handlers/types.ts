import type BigNumber from 'bignumber.js';
import type { ChainEntity } from '../../../entities/chain.ts';
import type { BoostPromoEntity } from '../../../entities/promo.ts';
import type { TokenEntity } from '../../../entities/token.ts';
import type { VaultEntity } from '../../../entities/vault.ts';
import type {
  AllowanceTokenAmount,
  InputTokenAmount,
  TokenAmount,
  ZapDepositQuote,
  ZapQuoteStep,
  ZapQuoteStepSwapAggregator,
} from '../transact-types.ts';
import type { OrderInput, OrderOutput, ZapStep } from '../zap/types.ts';
import type { ChainTransactHelpers, ZapTransactHelpers } from '../strategies/IStrategy.ts';

/** Source handler kind: 'swap' (token-in → output), 'vault' (vault-share-in → output). */
export type SourceHandlerKind = 'swap' | 'vault';

export type SourceHandlerQuote<Q = unknown> = {
  /** For UI preview of the src-side portion of the route. */
  sourceSteps: ZapQuoteStep[];
  /** Amount of the handler's output token produced by the src execution. */
  outputAmount: BigNumber;
  /** Src-chain approvals needed by the caller. */
  allowances: AllowanceTokenAmount[];
  /** Src-chain leftovers returned to the user. */
  returned: TokenAmount[];
  /** Src-side tokens to include as `order.outputs` with `minOutputAmount=0`. */
  dustTokens: TokenEntity[];
  /** True when src produced the output token via conversion; the orchestrator uses this to decide whether to apply slippage to the output amount. */
  slippageAppliesToOutput: boolean;
  state: Q;
};

/** ZapStep composition returned by a {@link ISourceHandler.fetchZapSteps}. */
export type SourceHandlerSteps = {
  /** Src-chain `ZapStep`s that run before the orchestrator's hand-off step. */
  zapSteps: ZapStep[];
  /** Share token for vault-src; input token for swap-src. */
  orderInputs: OrderInput[];
  /** What the underlying flow produces, with slippage-applied minimums. */
  orderOutputs: OrderOutput[];
};

/** 'vault' (input → vault deposit) */
export type VaultDestState = { kind: 'vault'; destQuote: ZapDepositQuote };
/**  'swap' (input → target token) */
export type SwapDestState = { kind: 'swap'; swapStep: ZapQuoteStepSwapAggregator };
/** 'passthrough' (input → user) */
export type PassthroughState = { kind: 'passthrough' };
export type DestState = VaultDestState | SwapDestState | PassthroughState;

export function isVaultDestState(state: DestState): state is VaultDestState {
  return state.kind === 'vault';
}

export type DestHandlerQuote<Q = DestState> = {
  destSteps: ZapQuoteStep[];
  /** Final user outputs on the dst chain (vault shares, target token, or the handler's input token depending on handler). */
  outputs: TokenAmount[];
  returned: TokenAmount[];
  dustTokens: TokenEntity[];
  /**
   * Dst-chain allowances the user would need on the recovery (oversize-fallback) path.
   * Normal flow ignores this — the CCTP hook executes with the receiver contract's own approvals.
   */
  allowances: AllowanceTokenAmount[];
  state: Q;
};

/** Context passed to source-side handlers (pre-hand-off). */
export type SourceHandlerContext = {
  /** Src-chain zap helpers (the orchestrator is bound to the page vault). */
  helpers: ZapTransactHelpers;
  sourceChainId: ChainEntity['id'];
  /** Token the source handler emits; the orchestrator hands it off to the dest handler. */
  outputToken: TokenEntity;
  slippage: number;
  /** Page vault id — dst on deposit, src on withdraw. Used as the swap-aggregator routing hint. */
  pageVaultId: VaultEntity['id'];
  /** Async resolver for vault-bound `ZapTransactHelpers`; called by `VaultSourceHandler` with its own src vault id. */
  resolveHelpersForVault: (vaultId: VaultEntity['id']) => Promise<ZapTransactHelpers>;
  /** unstake the source vault's shares from this boost (from the option's `boostId`) */
  boostId?: BoostPromoEntity['id'];
  /** quote only options that need no aggregator swap */
  swaplessOnly?: boolean;
};

/**
 * Context passed to dest-side handlers (post-hand-off). `helpers` is the common-denominator
 * `ChainTransactHelpers` so the dst-only recovery path can build a context without src-chain data.
 */
export type DestHandlerContext = {
  /** Dst-chain helpers (common-denominator shape; vault-dst upgrades via `resolveHelpersForVault`). */
  helpers: ChainTransactHelpers;
  destChainId: ChainEntity['id'];
  /** Token the dest handler consumes; the orchestrator delivers it from the source handler. */
  inputToken: TokenEntity;
  slippage: number;
  /** Page vault id hint for swap-aggregator routing (dst on deposit, src on withdraw/recovery). */
  pageVaultId: VaultEntity['id'];
  /** Async resolver for vault-bound `ZapTransactHelpers`; called by `VaultDestHandler` with its own dst vault id. */
  resolveHelpersForVault: (vaultId: VaultEntity['id']) => Promise<ZapTransactHelpers>;
  /** stake the destination vault's shares into this boost (from the option's `boostId`) */
  boostId?: BoostPromoEntity['id'];
  /** quote only options that need no aggregator swap */
  swaplessOnly?: boolean;
};

export interface ISourceHandler<Q = unknown> {
  readonly kind: SourceHandlerKind;
  fetchQuote(input: InputTokenAmount, ctx: SourceHandlerContext): Promise<SourceHandlerQuote<Q>>;
  fetchZapSteps(
    quote: SourceHandlerQuote<Q>,
    ctx: SourceHandlerContext
  ): Promise<SourceHandlerSteps>;
}

/** ZapStep composition returned by {@link IDestHandler.fetchZapSteps}; passthrough returns an empty `zapSteps`. */
export type DestHandlerSteps = {
  zapSteps: ZapStep[];
  orderOutputs: OrderOutput[];
  expectedTokens: TokenEntity[];
};

export interface IDestHandler<Q extends DestState = DestState> {
  readonly kind: Q['kind'];
  fetchQuote(inputAmount: BigNumber, ctx: DestHandlerContext): Promise<DestHandlerQuote<Q>>;
  fetchZapSteps(quote: DestHandlerQuote<Q>, ctx: DestHandlerContext): Promise<DestHandlerSteps>;
}
