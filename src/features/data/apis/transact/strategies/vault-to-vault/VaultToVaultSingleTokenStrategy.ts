import type BigNumber from 'bignumber.js';
import type { Namespace, TFunction } from 'react-i18next';
import { BIG_ZERO } from '../../../../../../helpers/big-number.ts';
import { isFulfilledResult, isRejectedResult } from '../../../../../../helpers/promises.ts';
import { zapExecuteOrder } from '../../../../actions/wallet/zap.ts';
import type { BoostPromoEntity } from '../../../../entities/promo.ts';
import type { TokenEntity, TokenErc20 } from '../../../../entities/token.ts';
import { isVaultWithReceipt, type VaultEntity } from '../../../../entities/vault.ts';
import type { Step } from '../../../../reducers/wallet/stepper-types.ts';
import { TransactMode } from '../../../../reducers/wallet/transact-types.ts';
import { selectTokenByAddress } from '../../../../selectors/tokens.ts';
import { selectTransactSlippage } from '../../../../selectors/transact.ts';
import { selectVaultById } from '../../../../selectors/vaults.ts';
import { selectWalletAddress } from '../../../../selectors/wallet.ts';
import { getTransactApi } from '../../../instances.ts';
import { buildDustOutputs, mergeOutputs } from '../../handlers/dust.ts';
import type {
  DestHandlerContext,
  DestHandlerQuote,
  IDestHandler,
  ISourceHandler,
  SourceHandlerContext,
  SourceHandlerQuote,
} from '../../handlers/types.ts';
import { VaultDestHandler } from '../../handlers/vault/VaultDestHandler.ts';
import { VaultSourceHandler } from '../../handlers/vault/VaultSourceHandler.ts';
import { mergeTokenAmounts, slipBy } from '../../helpers/amounts.ts';
import { boostIdForLeg, unstakesFromBoost, zapTxnNoun } from '../../helpers/boost.ts';
import { buildFeeZapSteps, optionFeeEndpoints, resolveZapFee } from '../../helpers/fee.ts';
import {
  createOptionId,
  createQuoteId,
  createSelectionId,
  onlyOneInput,
  onlyOneToken,
} from '../../helpers/options.ts';
import {
  calculatePriceImpact,
  convertVaultShareToDepositTokenAmount,
  ZERO_FEE,
} from '../../helpers/quotes.ts';
import { NO_RELAY } from '../../helpers/zap.ts';
import {
  type AllowanceTokenAmount,
  type InputTokenAmount,
  isZapQuoteStepFee,
  SelectionOrder,
  type TokenAmount,
  type VaultToVaultSingleTokenDepositOption,
  type VaultToVaultSingleTokenDepositQuote,
  type VaultToVaultSingleTokenWithdrawOption,
  type VaultToVaultSingleTokenWithdrawQuote,
  type ZapFee,
  type ZapQuoteStep,
} from '../../transact-types.ts';
import type { UserlessZapRequest } from '../../zap/types.ts';
import { findBridgeTokenMin } from '../cross-chain/handlers/utils.ts';
import { isSerializableError } from '../error.ts';
import {
  type IZapStrategy,
  type IZapStrategyStatic,
  isZapTransactHelpers,
  type ZapTransactHelpers,
} from '../IStrategy.ts';
import type { VaultToVaultSingleTokenStrategyConfig } from '../strategy-configs.ts';
import { enumerateSameChainDstCandidates, enumerateSameChainSrcCandidates } from './enumeration.ts';

const strategyId = 'vault-to-vault-single-token';
type StrategyId = typeof strategyId;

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

type V2VOption = VaultToVaultSingleTokenDepositOption | VaultToVaultSingleTokenWithdrawOption;
type V2VRoute = { routingToken: TokenErc20; body: V2VQuoteBody };

const totalOutput = ({ body }: V2VRoute): BigNumber =>
  body.outputs.reduce((sum, output) => sum.plus(output.amount), BIG_ZERO);

// a quote's option names the one route it took, so re-quoting it at confirm checks the route that executes
const pinRoutingToken = <T extends V2VOption>(option: T, routingToken: TokenErc20): T => ({
  ...option,
  routingTokens: [routingToken],
});

class VaultToVaultSingleTokenStrategyImpl implements IZapStrategy<StrategyId> {
  public static readonly id = strategyId;
  public readonly id = strategyId;

  constructor(
    protected options: VaultToVaultSingleTokenStrategyConfig,
    protected helpers: ZapTransactHelpers
  ) {}

  // --- CONTEXT FACTORIES ---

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
    };
  }

  private async resolveHelpersForVault(vaultId: VaultEntity['id']): Promise<ZapTransactHelpers> {
    const helpers = await (await getTransactApi()).getHelpersForVault(
      vaultId,
      this.helpers.getState
    );
    if (!isZapTransactHelpers(helpers)) {
      throw new Error(`Vault ${vaultId} has no zap helpers configured`);
    }
    return helpers;
  }

  // --- OPTIONS ---

  async fetchDepositOptions(): Promise<VaultToVaultSingleTokenDepositOption[]> {
    const { vault, getState } = this.helpers;
    const state = getState();
    const walletAddress = selectWalletAddress(state);
    if (!walletAddress) return [];

    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const candidates = await enumerateSameChainSrcCandidates(vault.id, state, walletAddress);

    return candidates.flatMap(candidate => {
      const srcVault = selectVaultById(state, candidate.vaultId);
      if (!srcVault || !('contractAddress' in srcVault)) return [];
      const shareToken = selectTokenByAddress(state, candidate.chainId, srcVault.contractAddress);
      const selectionId = createSelectionId(
        candidate.chainId,
        [shareToken],
        `v2v:${candidate.vaultId}`
      );
      return [
        {
          id: createOptionId(strategyId, vault.id, selectionId, candidate.vaultId),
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
          routingTokens: candidate.routingTokens,
        },
      ];
    });
  }

  async fetchWithdrawOptions(): Promise<VaultToVaultSingleTokenWithdrawOption[]> {
    // if (true) return []; // --- withdrawals are disabled for the time being
    const { vault, getState } = this.helpers;
    const state = getState();
    if (!isVaultWithReceipt(vault)) return [];

    const shareToken = selectTokenByAddress(state, vault.chainId, vault.receiptTokenAddress);
    const candidates = await enumerateSameChainDstCandidates(vault.id, state);

    return candidates.flatMap(candidate => {
      const destVault = selectVaultById(state, candidate.vaultId);
      if (!destVault || !('contractAddress' in destVault)) return [];
      const destShareToken = selectTokenByAddress(
        state,
        candidate.chainId,
        destVault.contractAddress
      );
      const selectionId = createSelectionId(
        candidate.chainId,
        [destShareToken],
        `v2v-withdraw:${candidate.vaultId}`
      );
      return [
        {
          id: createOptionId(strategyId, vault.id, selectionId, candidate.vaultId),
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
          routingTokens: candidate.routingTokens,
        },
      ];
    });
  }

  // --- DIRECTION-AGNOSTIC CORE ---

  // every routing token of the option is quoted and the best destination output kept
  private async quoteVaultToVault(input: InputTokenAmount, option: V2VOption): Promise<V2VRoute> {
    const results = await Promise.allSettled(
      option.routingTokens.map(async (routingToken): Promise<V2VRoute> => {
        const route = { routingToken, body: await this.quoteVia(routingToken, input, option) };
        const output = totalOutput(route);
        if (!output.isFinite() || output.lte(BIG_ZERO)) {
          throw new Error(`[v2v] Route via ${routingToken.symbol} quoted no output`);
        }
        return route;
      })
    );

    const routes = results.filter(isFulfilledResult).map(result => result.value);
    if (routes.length) {
      return routes.reduce((best, route) =>
        totalOutput(best).gte(totalOutput(route)) ? best : route
      );
    }

    // prefer typed errors (e.g. CLM not calm / locked) so the UI shows its retry alert
    const failures = results.filter(isRejectedResult).map(result => result.reason);
    throw (
      failures.find(isSerializableError) ??
      failures[0] ??
      new Error(`[v2v] No routing token between ${option.srcVaultId} and ${option.destVaultId}`)
    );
  }

  private async quoteVia(
    routingToken: TokenErc20,
    input: InputTokenAmount,
    option: V2VOption
  ): Promise<V2VQuoteBody> {
    const state = this.helpers.getState();
    const slippage = selectTransactSlippage(state);

    const srcCtx = this.makeSourceContext(routingToken, boostIdForLeg(option, 'source'));
    const destCtx = this.makeDestContext(routingToken, boostIdForLeg(option, 'dest'));

    const srcHandler = new VaultSourceHandler(option.srcVaultId);
    const destHandler = new VaultDestHandler(option.destVaultId);

    const srcHandlerQuote = await srcHandler.fetchQuote(input, srcCtx);

    // Fee charged once on the routing token, between source and dest handlers. Matching endpoints come from
    // the option; the skim stays the runtime routing token / amount.
    const feeCtx = optionFeeEndpoints(option);
    const fee = feeCtx
      ? resolveZapFee(state, feeCtx, routingToken, srcHandlerQuote.outputAmount)
      : undefined;
    const netRoutingAmount = fee?.step?.netAmount ?? srcHandlerQuote.outputAmount;

    const inputAmount = srcHandlerQuote.slippageAppliesToOutput
      ? slipBy(netRoutingAmount, slippage, routingToken.decimals)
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
    const routingToken = onlyOneToken(quote.option.routingTokens);

    const srcCtx = this.makeSourceContext(routingToken, boostIdForLeg(quote.option, 'source'));
    const destCtx = this.makeDestContext(routingToken, boostIdForLeg(quote.option, 'dest'));

    const srcHandler: ISourceHandler = new VaultSourceHandler(quote.option.srcVaultId);
    const destHandler: IDestHandler = new VaultDestHandler(quote.option.destVaultId);

    const state = this.helpers.getState();
    const srcSteps = await srcHandler.fetchZapSteps(quote.srcHandlerQuote, srcCtx);
    const destSteps = await destHandler.fetchZapSteps(quote.destHandlerQuote, destCtx);

    // Fee re-derived on the slippage-floored routing amount
    const feeStep = quote.sourceSteps.find(isZapQuoteStepFee);
    const feeZaps = feeStep
      ? buildFeeZapSteps({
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
      message: t('Vault-TxnConfirm', {
        type: zapTxnNoun(
          t,
          isDeposit,
          isDeposit || unstakesFromBoost(quote.steps) ? quote.option.boostId : undefined
        ),
      }),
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
    const { routingToken, body } = await this.quoteVaultToVault(onlyOneInput(inputs), option);
    return {
      id: createQuoteId(option.id),
      strategyId,
      option: pinRoutingToken(option, routingToken),
      inputs,
      ...body,
      steps: [...body.sourceSteps, ...body.destSteps, ...body.trailingSteps],
    };
  }

  async fetchWithdrawQuote(
    inputs: InputTokenAmount[],
    option: VaultToVaultSingleTokenWithdrawOption
  ): Promise<VaultToVaultSingleTokenWithdrawQuote> {
    const { routingToken, body } = await this.quoteVaultToVault(onlyOneInput(inputs), option);
    return {
      id: createQuoteId(option.id),
      strategyId,
      option: pinRoutingToken(option, routingToken),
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
