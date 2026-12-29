import BigNumber from 'bignumber.js';
import { uniqBy } from 'lodash-es';
import type { Namespace, TFunction } from 'react-i18next';
import { encodeFunctionData } from 'viem';
import { BoostAbi } from '../../../../../../config/abi/BoostAbi.ts';
import {
  BIG_ZERO,
  bigNumberToBigInt,
  fromWei,
  toWei,
} from '../../../../../../helpers/big-number.ts';
import { zapExecuteOrder } from '../../../../actions/wallet/zap.ts';
import type { BoostPromoEntity } from '../../../../entities/promo.ts';
import { isTokenEqual, type TokenEntity, type TokenErc20 } from '../../../../entities/token.ts';
import type { Step } from '../../../../reducers/wallet/stepper-types.ts';
import { selectBoostById } from '../../../../selectors/boosts.ts';
import { selectErc20TokenByAddress, selectTokenByAddress } from '../../../../selectors/tokens.ts';
import { selectVaultPricePerFullShare } from '../../../../selectors/vaults.ts';
import { selectWalletAddressOrThrow } from '../../../../selectors/wallet.ts';
import type { BeefyThunk } from '../../../../store/types.ts';
import { oracleAmountToMooAmount } from '../../../../utils/ppfs.ts';
import { unstakesFromBoost, zapTxnNoun } from '../../helpers/boost.ts';
import { getInsertIndex } from '../../helpers/zap.ts';
import type {
  AllowanceTokenAmount,
  InputTokenAmount,
  ZapDepositQuote,
  ZapQuoteStepStake,
  ZapQuoteStepUnstake,
  ZapStrategyIdToDepositOption,
  ZapStrategyIdToDepositQuote,
  ZapStrategyIdToWithdrawOption,
  ZapStrategyIdToWithdrawQuote,
} from '../../transact-types.ts';
import { isStandardVaultType } from '../../vaults/IVaultType.ts';
import {
  BoostShareSource,
  CombinedShareSource,
  WalletShareSource,
} from '../../vaults/ShareSource.ts';
import type { ZapStep } from '../../zap/types.ts';
import type {
  IComposableStrategy,
  TransactHelpers,
  UserlessZapDepositBreakdown,
  UserlessZapWithdrawBreakdown,
  ZapTransactHelpers,
} from '../IStrategy.ts';
import type { ZapStrategyId } from '../strategy-configs.ts';

const quotePulls = (allowances: AllowanceTokenAmount[], token: TokenEntity) =>
  allowances.some(allowance => isTokenEqual(allowance.token, token));

type DepositOption = ZapStrategyIdToDepositOption<ZapStrategyId>;
type DepositQuote = ZapStrategyIdToDepositQuote<ZapStrategyId>;
type WithdrawOption = ZapStrategyIdToWithdrawOption<ZapStrategyId>;
type WithdrawQuote = ZapStrategyIdToWithdrawQuote<ZapStrategyId>;

const isSameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Stakes the share output of a composable deposit route into a boost; the inner route stays boost-unaware.
 * Must be the outermost decorator: the stake has to run after the fee transfer and every other step.
 */
export class BoostStrategy implements IComposableStrategy {
  public readonly id: ZapStrategyId;
  private readonly shareToken: TokenErc20;
  private readonly receiptToken: TokenErc20;
  private readonly walletShares: WalletShareSource;

  constructor(
    private readonly inner: IComposableStrategy,
    private readonly helpers: ZapTransactHelpers,
    private readonly boost: BoostPromoEntity
  ) {
    this.id = inner.id;
    const { vault, getState } = helpers;
    const state = getState();
    this.shareToken = selectErc20TokenByAddress(state, vault.chainId, vault.contractAddress);
    this.receiptToken = selectErc20TokenByAddress(state, boost.chainId, boost.contractAddress);
    this.walletShares = new WalletShareSource(this.shareToken);
  }

  get disableVaultDeposit() {
    return this.inner.disableVaultDeposit;
  }

  get disableVaultWithdraw() {
    return this.inner.disableVaultWithdraw;
  }

  beforeQuote(): Promise<void> {
    return this.inner.beforeQuote?.() ?? Promise.resolve();
  }

  beforeStep(): Promise<void> {
    return this.inner.beforeStep?.() ?? Promise.resolve();
  }

  getHelpers(): TransactHelpers {
    return this.inner.getHelpers();
  }

  fetchDepositOptions() {
    return this.inner.fetchDepositOptions();
  }

  fetchWithdrawOptions() {
    return this.inner.fetchWithdrawOptions();
  }

  canAcceptTokenAsDeposit(token: TokenEntity): Promise<boolean> {
    return this.inner.canAcceptTokenAsDeposit(token);
  }

  canEmitTokenAsWithdraw(token: TokenEntity): Promise<boolean> {
    return this.inner.canEmitTokenAsWithdraw(token);
  }

  getRoutingTokens(): readonly TokenErc20[] {
    return this.inner.getRoutingTokens();
  }

  async fetchDepositQuote(
    inputs: InputTokenAmount[],
    option: DepositOption
  ): Promise<DepositQuote> {
    const quote = await this.inner.fetchDepositQuote(inputs, option);
    const stake: ZapQuoteStepStake = {
      type: 'stake',
      boostId: this.boost.id,
      inputs: [{ token: this.shareToken, amount: this.estimateShares(quote) }],
    };
    return { ...quote, steps: [...quote.steps, stake] } as DepositQuote;
  }

  async fetchDepositUserlessZapBreakdown(
    quote: DepositQuote
  ): Promise<UserlessZapDepositBreakdown> {
    const breakdown = await this.inner.fetchDepositUserlessZapBreakdown({
      ...quote,
      steps: quote.steps.filter(step => step.type !== 'stake'),
    } as DepositQuote);
    const { order, steps } = breakdown.zapRequest;

    const shareOutput = order.outputs.find(output =>
      isSameAddress(output.token, this.shareToken.address)
    );
    if (!shareOutput || shareOutput.minOutputAmount === '0') {
      throw new Error('Boost: inner route has no share token output to stake');
    }

    steps.push(this.buildStakeZapStep(new BigNumber(shareOutput.minOutputAmount)));
    // stake mints the receipt 1:1 for the shares it pulls: the share floor moves to the receipt, shares become dust
    order.outputs = [
      { token: this.receiptToken.address, minOutputAmount: shareOutput.minOutputAmount },
      ...order.outputs.map(output =>
        output === shareOutput ? { ...output, minOutputAmount: '0' } : output
      ),
    ];

    const shares = breakdown.minBalances.get(this.shareToken);
    if (shares.gt(0)) {
      breakdown.minBalances.subtract({ token: this.shareToken, amount: shares });
      breakdown.minBalances.add({ token: this.receiptToken, amount: shares });
    }
    breakdown.expectedTokens = uniqBy([this.receiptToken, ...breakdown.expectedTokens], token =>
      token.address.toLowerCase()
    );

    return breakdown;
  }

  async fetchDepositStep(quote: DepositQuote, t: TFunction<Namespace>): Promise<Step> {
    const zapAction: BeefyThunk = async (dispatch, getState, extraArgument) => {
      const { zapRequest, expectedTokens } = await this.fetchDepositUserlessZapBreakdown(quote);
      const walletAction = zapExecuteOrder(
        quote.option.vaultId,
        zapRequest,
        expectedTokens,
        this.boost.id
      );
      return walletAction(dispatch, getState, extraArgument);
    };

    return {
      step: 'zap-in',
      message: t('Vault-TxnConfirm', { type: zapTxnNoun(t, true, this.boost.id) }),
      action: zapAction,
      pending: false,
      extraInfo: { zap: true, vaultId: quote.option.vaultId },
    };
  }

  async fetchWithdrawQuote(
    inputs: InputTokenAmount[],
    option: WithdrawOption
  ): Promise<WithdrawQuote> {
    const quote = await this.inner.fetchWithdrawQuote(inputs, option);
    const shareAllowance = quote.allowances.find(allowance =>
      isTokenEqual(allowance.token, this.shareToken)
    );
    if (!shareAllowance) {
      throw new Error('Boost: inner route does not pull the share token');
    }
    const walletWei = this.walletShares.sharesWeiFromState(this.helpers.getState());
    const inWallet = BigNumber.min(
      shareAllowance.amount,
      fromWei(walletWei, this.shareToken.decimals)
    );
    const staked = shareAllowance.amount.minus(inWallet);
    const unstake: ZapQuoteStepUnstake = {
      type: 'unstake',
      boostId: this.boost.id,
      outputs: [{ token: this.shareToken, amount: staked }],
    };
    return {
      ...quote,
      steps: staked.gt(0) ? [unstake, ...quote.steps] : quote.steps,
      // the wallet's shares go first, the receipt covers the rest
      allowances: quote.allowances.flatMap(allowance =>
        allowance === shareAllowance
          ? [
              ...(staked.gt(0) ? [{ ...allowance, token: this.receiptToken, amount: staked }] : []),
              ...(inWallet.gt(0) ? [{ ...allowance, amount: inWallet }] : []),
            ]
          : [allowance]
      ),
    } as WithdrawQuote;
  }

  async fetchWithdrawUserlessZapBreakdown(
    quote: WithdrawQuote
  ): Promise<UserlessZapWithdrawBreakdown> {
    const breakdown = await this.inner.fetchWithdrawUserlessZapBreakdown({
      ...quote,
      steps: quote.steps.filter(step => step.type !== 'unstake'),
    } as WithdrawQuote);
    const { order, steps } = breakdown.zapRequest;

    const shareInput = order.inputs.find(input =>
      isSameAddress(input.token, this.shareToken.address)
    );
    if (!shareInput) {
      throw new Error('Boost: inner route has no share token input to unstake');
    }

    // follow the quote's split: wallet shares first (a partial no more than quoted), the receipt (1:1 with shares) unstaked for the rest
    const walletAllowance = quote.allowances.find(allowance =>
      isTokenEqual(allowance.token, this.shareToken)
    );
    const isMax = quote.inputs.every(input => input.max);
    const inWalletWei = !quotePulls(quote.allowances, this.receiptToken)
      ? new BigNumber(shareInput.amount)
      : walletAllowance
        ? BigNumber.min(
            shareInput.amount,
            await this.walletShares.fetchSharesWei(
              selectWalletAddressOrThrow(this.helpers.getState())
            ),
            ...(isMax ? [] : [toWei(walletAllowance.amount, this.shareToken.decimals)])
          )
        : BIG_ZERO;
    const unstakeWei = new BigNumber(shareInput.amount).minus(inWalletWei);
    order.inputs = order.inputs.flatMap(input =>
      input === shareInput
        ? [
            ...(unstakeWei.gt(0)
              ? [{ token: this.receiptToken.address, amount: unstakeWei.toString(10) }]
              : []),
            ...(inWalletWei.gt(0) ? [{ ...input, amount: inWalletWei.toString(10) }] : []),
          ]
        : [input]
    );
    if (unstakeWei.gt(0)) {
      steps.unshift(this.buildUnstakeZapStep(unstakeWei));
      order.outputs = uniqBy(
        [...order.outputs, { token: this.receiptToken.address, minOutputAmount: '0' }],
        output => output.token.toLowerCase()
      );
    }

    return breakdown;
  }

  async fetchWithdrawStep(quote: WithdrawQuote, t: TFunction<Namespace>): Promise<Step> {
    const zapAction: BeefyThunk = async (dispatch, getState, extraArgument) => {
      const { zapRequest, expectedTokens } = await this.fetchWithdrawUserlessZapBreakdown(quote);
      const walletAction = zapExecuteOrder(
        quote.option.vaultId,
        zapRequest,
        expectedTokens,
        this.boost.id
      );
      return walletAction(dispatch, getState, extraArgument);
    };

    return {
      step: 'zap-out',
      message: t('Vault-TxnConfirm', {
        type: zapTxnNoun(t, false, unstakesFromBoost(quote.steps) ? this.boost.id : undefined),
      }),
      action: zapAction,
      pending: false,
      extraInfo: { zap: true, vaultId: quote.option.vaultId },
    };
  }

  // `withdraw` burns the receipt the router holds; `exit` would claim nothing, the rewards accrue to the user
  private buildUnstakeZapStep(amountWei: BigNumber): ZapStep {
    return {
      target: this.boost.contractAddress,
      value: '0',
      data: encodeFunctionData({
        abi: BoostAbi,
        functionName: 'withdraw',
        args: [bigNumberToBigInt(amountWei)],
      }),
      tokens: [{ token: this.receiptToken.address, index: getInsertIndex(0) }],
    };
  }

  // listing the share token in `tokens` approves the boost to pull it and rewrites the amount to the router's balance
  private buildStakeZapStep(amountWei: BigNumber): ZapStep {
    return {
      target: this.boost.contractAddress,
      value: '0',
      data: encodeFunctionData({
        abi: BoostAbi,
        functionName: 'stake',
        args: [bigNumberToBigInt(amountWei)],
      }),
      tokens: [{ token: this.shareToken.address, index: getInsertIndex(0) }],
    };
  }

  // most routes quote their output in the deposit token; composer routes already quote shares
  private estimateShares(quote: ZapDepositQuote): BigNumber {
    const output = quote.outputs[0];
    if (!output) {
      return new BigNumber(0);
    }
    if (isTokenEqual(output.token, this.shareToken)) {
      return output.amount;
    }
    const { vault, getState } = this.helpers;
    const state = getState();
    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    return oracleAmountToMooAmount(
      this.shareToken,
      depositToken,
      selectVaultPricePerFullShare(state, vault.id),
      output.amount
    );
  }
}

function selectBoostOfVault(helpers: ZapTransactHelpers, boostId: BoostPromoEntity['id']) {
  const boost = selectBoostById(helpers.getState(), boostId);
  if (boost.vaultId !== helpers.vault.id) {
    throw new Error(`Boost ${boostId} is for vault ${boost.vaultId}, not ${helpers.vault.id}`);
  }
  return boost;
}

/** the route as is, or decorated to also stake into `boostId` */
export function withBoost(
  strategy: IComposableStrategy,
  helpers: ZapTransactHelpers,
  boostId: BoostPromoEntity['id'] | undefined
): IComposableStrategy {
  return boostId
    ? new BoostStrategy(strategy, helpers, selectBoostOfVault(helpers, boostId))
    : strategy;
}

/** helpers for a route that stakes into / unstakes from `boostId`; pass the quote's allowances when building its order */
export function withBoostShares(
  helpers: ZapTransactHelpers,
  boostId: BoostPromoEntity['id'] | undefined,
  quotedAllowances?: AllowanceTokenAmount[]
): ZapTransactHelpers {
  if (!boostId) {
    return helpers;
  }
  const { vaultType } = helpers;
  if (!isStandardVaultType(vaultType)) {
    throw new Error(`Boost ${boostId}: only standard vault shares can be staked`);
  }
  const boost = selectBoostOfVault(helpers, boostId);
  const staked = new BoostShareSource(boost, vaultType.shareToken);
  // the wallet only if the quote pulls from it (before quoting: if the app sees shares there)
  const inWallet = quotedAllowances
    ? quotePulls(quotedAllowances, vaultType.shareToken)
    : vaultType.shareSource.sharesWeiFromState(helpers.getState()).gt(0);
  return {
    ...helpers,
    vaultType: vaultType.withShareSource(
      inWallet ? new CombinedShareSource([staked, vaultType.shareSource]) : staked
    ),
  };
}
