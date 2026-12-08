import type { Namespace, TFunction } from 'react-i18next';
import type { Step } from '../../../../reducers/wallet/stepper-types.ts';
import { TransactMode } from '../../../../reducers/wallet/transact-types.ts';
import { isVaultWithReceipt, type VaultEntity } from '../../../../entities/vault.ts';
import { selectTokenByAddress } from '../../../../selectors/tokens.ts';
import { selectTransactSlippage } from '../../../../selectors/transact.ts';
import { selectVaultById } from '../../../../selectors/vaults.ts';
import { selectWalletAddress } from '../../../../selectors/wallet.ts';
import { zapExecuteOrder } from '../../../../actions/wallet/zap.ts';
import { getRoutingTokensForChain } from '../../../../../../config/vault-to-vault/routing-tokens.ts';
import { allFulfilled } from '../../../../../../helpers/promises.ts';
import { mergeTokenAmounts, slipBy } from '../../helpers/amounts.ts';
import { mergeTokenLists, uniqueTokens } from '../../helpers/tokens.ts';
import { boostIdForLeg, zapTxnNoun } from '../../helpers/boost.ts';
import { buildFeeZapSteps, optionFeeEndpoints, resolveZapFee } from '../../helpers/fee.ts';
import {
  createOptionId,
  createQuoteId,
  createSelectionId,
  isSwaplessZapOption,
  onlyOneInput,
} from '../../helpers/options.ts';
import {
  calculatePriceImpact,
  convertVaultShareToDepositTokenAmount,
  ZERO_FEE,
} from '../../helpers/quotes.ts';
import { NO_RELAY } from '../../helpers/zap.ts';
import { buildDustOutputs, mergeOutputs } from '../../handlers/dust.ts';
import { VaultSourceHandler } from '../../handlers/vault/VaultSourceHandler.ts';
import { VaultDestHandler } from '../../handlers/vault/VaultDestHandler.ts';
import { findBridgeTokenMin } from '../cross-chain/handlers/utils.ts';
import type {
  DestHandlerContext,
  DestHandlerQuote,
  IDestHandler,
  ISourceHandler,
  SourceHandlerContext,
  SourceHandlerQuote,
} from '../../handlers/types.ts';
import {
  SelectionOrder,
  type AllowanceTokenAmount,
  type InputTokenAmount,
  isZapQuoteStepFee,
  type TokenAmount,
  type VaultToVaultSingleTokenDepositOption,
  type VaultToVaultSingleTokenDepositQuote,
  type VaultToVaultSingleTokenWithdrawOption,
  type VaultToVaultSingleTokenWithdrawQuote,
  type ZapFee,
  type ZapQuoteStep,
} from '../../transact-types.ts';
import type { UserlessZapRequest } from '../../zap/types.ts';
import {
  type IZapStrategy,
  isComposableStrategy,
  type IZapStrategyStatic,
  type ZapTransactHelpers,
  isZapTransactHelpers,
} from '../IStrategy.ts';
import type { VaultToVaultSingleTokenStrategyConfig } from '../strategy-configs.ts';
import { getTransactApi } from '../../../instances.ts';
import { createCachedFactory } from '../../../../utils/factory-utils.ts';
import type { BoostPromoEntity } from '../../../../entities/promo.ts';
import { isTokenNative, type TokenEntity } from '../../../../entities/token.ts';
import { tokenInList } from '../../../../../../helpers/tokens.ts';
import {
  enumerateSameChainDstCandidates,
  enumerateSameChainSrcCandidates,
  findSameChainSrcVaults,
  type SameChainVaultCandidate,
} from './enumeration.ts';

const strategyId = 'vault-to-vault-single-token';
type StrategyId = typeof strategyId;

type SrcRoute = { candidate: SameChainVaultCandidate; routingToken: TokenEntity };

type ZapTokens = { all: TokenEntity[]; swapless: TokenEntity[] };

/** Single tokens a vault takes in / pays out via composable strategies; swapless = no aggregator */
async function fetchZapTokens(
  helpers: ZapTransactHelpers,
  mode: TransactMode.Deposit | TransactMode.Withdraw
): Promise<ZapTokens> {
  const api = await getTransactApi();
  const strategies = (await api.getInnerZapStrategiesForVault(helpers)).filter(
    isComposableStrategy
  );
  const options =
    mode === TransactMode.Deposit ?
      (await allFulfilled(strategies.map(s => s.fetchDepositOptions())))
        .flat()
        .map(option => ({ option, tokens: option.inputs }))
    : (await allFulfilled(strategies.map(s => s.fetchWithdrawOptions())))
        .flat()
        .map(option => ({ option, tokens: option.wantedOutputs }));
  const single = options.filter(({ tokens }) => tokens.length === 1);
  return {
    all: uniqueTokens(single.flatMap(({ tokens }) => tokens)),
    swapless: uniqueTokens(
      single
        .filter(({ option }) => isSwaplessZapOption(option))
        .flatMap(({ tokens }) => tokens)
        .filter(token => !isTokenNative(token))
    ),
  };
}

type V2VQuoteBody = {
  sourceSteps: ZapQuoteStep[];
  destSteps: ZapQuoteStep[];
  trailingSteps: ZapQuoteStep[];
  outputs: TokenAmount[];
  returned: TokenAmount[];
  allowances: AllowanceTokenAmount[];
  priceImpact: number;
  fee: ZapFee;
  srcHandlerQuote: SourceHandlerQuote;
  destHandlerQuote: DestHandlerQuote;
};

class VaultToVaultSingleTokenStrategyImpl implements IZapStrategy<StrategyId> {
  public static readonly id = strategyId;
  public readonly id = strategyId;

  constructor(
    protected options: VaultToVaultSingleTokenStrategyConfig,
    protected helpers: ZapTransactHelpers
  ) {}

  // --- CONTEXT FACTORIES ---

  // a shared-token route exists to skip swaps: its aggregator options would only add requests
  private isSharedTokenRoute(routingToken: TokenEntity): boolean {
    const { vault, getState } = this.helpers;
    return !tokenInList(routingToken, getRoutingTokensForChain(vault.chainId, getState()));
  }

  private makeSourceContext(
    routingToken: TokenEntity,
    boostId?: BoostPromoEntity['id']
  ): SourceHandlerContext {
    return {
      helpers: this.helpers,
      sourceChainId: this.helpers.vault.chainId,
      outputToken: routingToken,
      slippage: selectTransactSlippage(this.helpers.getState()),
      pageVaultId: this.helpers.vault.id,
      resolveHelpersForVault: vaultId => this.resolveHelpersForVault(vaultId),
      boostId,
      swaplessOnly: this.isSharedTokenRoute(routingToken),
    };
  }

  private makeDestContext(
    routingToken: TokenEntity,
    boostId?: BoostPromoEntity['id']
  ): DestHandlerContext {
    return {
      helpers: this.helpers,
      destChainId: this.helpers.vault.chainId,
      inputToken: routingToken,
      slippage: selectTransactSlippage(this.helpers.getState()),
      pageVaultId: this.helpers.vault.id,
      resolveHelpersForVault: vaultId => this.resolveHelpersForVault(vaultId),
      boostId,
      swaplessOnly: this.isSharedTokenRoute(routingToken),
    };
  }

  private async resolveHelpersForVault(vaultId: VaultEntity['id']): Promise<ZapTransactHelpers> {
    const helpers = await (
      await getTransactApi()
    ).getHelpersForVault(vaultId, this.helpers.getState);
    if (!isZapTransactHelpers(helpers)) {
      throw new Error(`Vault ${vaultId} has no zap helpers configured`);
    }
    return helpers;
  }

  // --- OPTIONS ---

  private async fetchRoutingTokenRoutes(
    routingTokens: TokenEntity[],
    walletAddress: string
  ): Promise<SrcRoute[]> {
    const { vault, getState } = this.helpers;
    const perToken = await Promise.all(
      routingTokens.map(async routingToken =>
        (
          await enumerateSameChainSrcCandidates(vault.id, getState(), walletAddress, routingToken)
        ).map(candidate => ({ candidate, routingToken }))
      )
    );
    return perToken.flat();
  }

  // tokens both vaults handle without an aggregator swap: routing through one skips the round trip
  private async fetchSharedTokenRoutes(
    routingTokens: TokenEntity[],
    destTokens: TokenEntity[],
    walletAddress: string
  ): Promise<SrcRoute[]> {
    if (!destTokens.length) return [];
    const { vault, getState } = this.helpers;
    const candidates = findSameChainSrcVaults(vault.id, getState(), walletAddress);
    if (!candidates.length) return [];

    const perSource = await allFulfilled(
      candidates.map(async candidate => {
        const srcHelpers = await this.resolveHelpersForVault(candidate.vaultId);
        const srcTokens = (await fetchZapTokens(srcHelpers, TransactMode.Withdraw)).swapless;
        return srcTokens
          .filter(token => tokenInList(token, destTokens) && !tokenInList(token, routingTokens))
          .map(routingToken => ({ candidate, routingToken }));
      })
    );
    return perSource.flat();
  }

  async fetchDepositOptions(): Promise<VaultToVaultSingleTokenDepositOption[]> {
    const { vault, getState } = this.helpers;
    const state = getState();
    const walletAddress = selectWalletAddress(state);
    if (!walletAddress) return [];

    const chainRoutingTokens = getRoutingTokensForChain(vault.chainId, state);
    if (!chainRoutingTokens.length) return [];
    const pageTokens = await fetchZapTokens(this.helpers, TransactMode.Deposit);
    // the transact gate no longer ensures this vault takes the routing token
    const routingTokens = chainRoutingTokens.filter(token => tokenInList(token, pageTokens.all));
    const routes = (
      await Promise.all([
        this.fetchRoutingTokenRoutes(routingTokens, walletAddress),
        this.fetchSharedTokenRoutes(chainRoutingTokens, pageTokens.swapless, walletAddress),
      ])
    ).flat();

    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const results: VaultToVaultSingleTokenDepositOption[] = [];

    for (const { candidate, routingToken } of routes) {
      const srcVault = selectVaultById(state, candidate.vaultId);
      if (!srcVault || !('contractAddress' in srcVault)) continue;
      const shareToken = selectTokenByAddress(state, candidate.chainId, srcVault.contractAddress);
      // one selection per source vault: its routes compete on quote
      const selectionId = createSelectionId(
        candidate.chainId,
        [shareToken],
        `v2v:${candidate.vaultId}`
      );
      results.push({
        id: createOptionId(strategyId, vault.id, selectionId, routingToken.address),
        strategyId,
        mode: TransactMode.Deposit,
        vaultId: vault.id,
        chainId: vault.chainId,
        selectionId,
        selectionOrder: SelectionOrder.VaultToVault,
        selectionHideIfZeroBalance: true,
        inputs: [shareToken],
        wantedOutputs: [depositToken],
        srcVaultId: candidate.vaultId,
        destVaultId: vault.id,
        routingToken,
      });
    }
    return results;
  }

  async fetchWithdrawOptions(): Promise<VaultToVaultSingleTokenWithdrawOption[]> {
    // if (true) return []; // --- withdrawals are disabled for the time being
    const { vault, getState } = this.helpers;
    const state = getState();
    const chainRoutingTokens = getRoutingTokensForChain(vault.chainId, state);
    if (!chainRoutingTokens.length) return [];
    if (!isVaultWithReceipt(vault)) return [];
    const pageTokens = await fetchZapTokens(this.helpers, TransactMode.Withdraw);
    const routingTokens = mergeTokenLists(
      chainRoutingTokens.filter(token => tokenInList(token, pageTokens.all)),
      pageTokens.swapless
    );
    // a destination's swapless deposit tokens, fetched once across routing tokens
    const swaplessDepositsOf = createCachedFactory(
      async (vaultId: VaultEntity['id']) =>
        (await fetchZapTokens(await this.resolveHelpersForVault(vaultId), TransactMode.Deposit))
          .swapless,
      vaultId => vaultId
    );

    const shareToken = selectTokenByAddress(state, vault.chainId, vault.receiptTokenAddress);
    const results: VaultToVaultSingleTokenWithdrawOption[] = [];

    for (const routingToken of routingTokens) {
      let candidates = await enumerateSameChainDstCandidates(vault.id, state, routingToken);
      if (this.isSharedTokenRoute(routingToken)) {
        // shared-token routes quote swapless options only, so the destination must take it directly
        candidates = (
          await allFulfilled(
            candidates.map(async candidate =>
              tokenInList(routingToken, await swaplessDepositsOf(candidate.vaultId)) ?
                [candidate]
              : []
            )
          )
        ).flat();
      }
      for (const candidate of candidates) {
        const destVault = selectVaultById(state, candidate.vaultId);
        if (!destVault || !('contractAddress' in destVault)) continue;
        const destShareToken = selectTokenByAddress(
          state,
          candidate.chainId,
          destVault.contractAddress
        );
        // one selection per destination vault: its routes compete on quote
        const selectionId = createSelectionId(
          candidate.chainId,
          [destShareToken],
          `v2v-withdraw:${candidate.vaultId}`
        );
        results.push({
          id: createOptionId(strategyId, vault.id, selectionId, routingToken.address),
          strategyId,
          mode: TransactMode.Withdraw,
          vaultId: vault.id,
          chainId: vault.chainId,
          selectionId,
          selectionOrder: SelectionOrder.VaultToVault,
          inputs: [shareToken],
          wantedOutputs: [destShareToken],
          srcVaultId: vault.id,
          destVaultId: candidate.vaultId,
          routingToken,
        });
      }
    }
    return results;
  }

  // --- DIRECTION-AGNOSTIC CORE ---

  private async quoteVaultToVault(
    input: InputTokenAmount,
    option: VaultToVaultSingleTokenDepositOption | VaultToVaultSingleTokenWithdrawOption
  ): Promise<V2VQuoteBody> {
    const state = this.helpers.getState();
    const slippage = selectTransactSlippage(state);
    const { routingToken } = option;

    const srcCtx = this.makeSourceContext(routingToken, boostIdForLeg(option, 'source'));
    const destCtx = this.makeDestContext(routingToken, boostIdForLeg(option, 'dest'));

    const srcHandler = new VaultSourceHandler(option.srcVaultId);
    const destHandler = new VaultDestHandler(option.destVaultId);

    const srcHandlerQuote = await srcHandler.fetchQuote(input, srcCtx);

    // Fee charged once on the routing token, between source and dest handlers. Matching endpoints come from
    // the option; the skim stays the runtime routing token / amount.
    const feeCtx = optionFeeEndpoints(option);
    const fee =
      feeCtx ? resolveZapFee(state, feeCtx, routingToken, srcHandlerQuote.outputAmount) : undefined;
    const netRoutingAmount = fee?.step?.netAmount ?? srcHandlerQuote.outputAmount;

    const inputAmount =
      srcHandlerQuote.slippageAppliesToOutput ?
        slipBy(netRoutingAmount, slippage, routingToken.decimals)
      : netRoutingAmount;

    const destHandlerQuote = await destHandler.fetchQuote(inputAmount, destCtx);

    const sourceSteps = [
      ...srcHandlerQuote.sourceSteps.filter(s => s.type !== 'unused'),
      ...(fee?.step ? [fee.step] : []),
    ];
    const destSteps = destHandlerQuote.destSteps.filter(s => s.type !== 'unused');
    // the dest is quoted on the slippage floor; the held-back routing token is the user's, not a loss
    const returned = mergeTokenAmounts(
      srcHandlerQuote.returned,
      [{ token: routingToken, amount: netRoutingAmount.minus(inputAmount) }],
      destHandlerQuote.returned
    );
    const trailingSteps: ZapQuoteStep[] =
      returned.length > 0 ? [{ type: 'unused', outputs: returned }] : [];

    const inputForPricing = convertVaultShareToDepositTokenAmount(
      state,
      option.srcVaultId,
      input.amount
    );

    return {
      sourceSteps,
      destSteps,
      trailingSteps,
      outputs: destHandlerQuote.outputs,
      returned,
      allowances: srcHandlerQuote.allowances,
      priceImpact: calculatePriceImpact(
        [inputForPricing],
        destHandlerQuote.outputs,
        returned,
        state
      ),
      fee: fee?.display ?? ZERO_FEE,
      srcHandlerQuote,
      destHandlerQuote,
    };
  }

  private async stepVaultToVault(
    quote: VaultToVaultSingleTokenDepositQuote | VaultToVaultSingleTokenWithdrawQuote,
    t: TFunction<Namespace>
  ): Promise<Step> {
    const { routingToken } = quote.option;

    const srcCtx = this.makeSourceContext(routingToken, boostIdForLeg(quote.option, 'source'));
    const destCtx = this.makeDestContext(routingToken, boostIdForLeg(quote.option, 'dest'));

    const srcHandler: ISourceHandler = new VaultSourceHandler(quote.option.srcVaultId);
    const destHandler: IDestHandler = new VaultDestHandler(quote.option.destVaultId);

    const state = this.helpers.getState();
    const srcSteps = await srcHandler.fetchZapSteps(quote.srcHandlerQuote, srcCtx);
    const destSteps = await destHandler.fetchZapSteps(quote.destHandlerQuote, destCtx);

    // Fee re-derived on the slippage-floored routing amount
    const feeStep = quote.sourceSteps.find(isZapQuoteStepFee);
    const feeZaps =
      feeStep ?
        buildFeeZapSteps({
          state,
          token: routingToken,
          grossAmount: findBridgeTokenMin(srcSteps.orderOutputs, routingToken),
          recipient: feeStep.recipient,
          bps: feeStep.bps,
        }).zaps
      : [];

    const srcDust = buildDustOutputs(quote.srcHandlerQuote.dustTokens);
    const destDust = buildDustOutputs(quote.destHandlerQuote.dustTokens);
    const orderOutputs = mergeOutputs(destSteps.orderOutputs, mergeOutputs(srcDust, destDust));

    const zapRequest: UserlessZapRequest = {
      order: {
        inputs: srcSteps.orderInputs,
        outputs: orderOutputs,
        relay: NO_RELAY,
      },
      steps: [...srcSteps.zapSteps, ...feeZaps, ...destSteps.zapSteps],
    };

    const isDeposit = quote.option.mode === TransactMode.Deposit;
    return {
      step: isDeposit ? 'zap-in' : 'zap-out',
      message: t('Vault-TxnConfirm', { type: zapTxnNoun(t, isDeposit, quote.option.boostId) }),
      action: zapExecuteOrder(
        this.helpers.vault.id,
        zapRequest,
        destSteps.expectedTokens,
        quote.option.boostId
      ),
      pending: false,
      extraInfo: { zap: true, vaultId: this.helpers.vault.id },
    };
  }

  async fetchDepositQuote(
    inputs: InputTokenAmount[],
    option: VaultToVaultSingleTokenDepositOption
  ): Promise<VaultToVaultSingleTokenDepositQuote> {
    const body = await this.quoteVaultToVault(onlyOneInput(inputs), option);
    return {
      id: createQuoteId(option.id),
      strategyId,
      option,
      inputs,
      ...body,
      steps: [...body.sourceSteps, ...body.destSteps, ...body.trailingSteps],
    };
  }

  async fetchWithdrawQuote(
    inputs: InputTokenAmount[],
    option: VaultToVaultSingleTokenWithdrawOption
  ): Promise<VaultToVaultSingleTokenWithdrawQuote> {
    const body = await this.quoteVaultToVault(onlyOneInput(inputs), option);
    return {
      id: createQuoteId(option.id),
      strategyId,
      option,
      inputs,
      ...body,
      steps: [...body.sourceSteps, ...body.destSteps, ...body.trailingSteps],
    };
  }

  async fetchDepositStep(
    quote: VaultToVaultSingleTokenDepositQuote,
    t: TFunction<Namespace>
  ): Promise<Step> {
    return this.stepVaultToVault(quote, t);
  }

  async fetchWithdrawStep(
    quote: VaultToVaultSingleTokenWithdrawQuote,
    t: TFunction<Namespace>
  ): Promise<Step> {
    return this.stepVaultToVault(quote, t);
  }
}

export const VaultToVaultSingleTokenStrategy =
  VaultToVaultSingleTokenStrategyImpl satisfies IZapStrategyStatic<StrategyId>;
