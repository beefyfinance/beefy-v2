import type BigNumber from 'bignumber.js';
import { partition, uniqBy } from 'lodash-es';
import type { Namespace, TFunction } from 'react-i18next';
import { allFulfilled, isFulfilledResult } from '../../../../helpers/promises.ts';
import type { ChainEntity } from '../../entities/chain.ts';
import type { BoostPromoEntity } from '../../entities/promo.ts';
import {
  isCowcentratedLikeVault,
  isStandardVault,
  type VaultEntity,
} from '../../entities/vault.ts';
import type { Step } from '../../reducers/wallet/stepper-types.ts';
import {
  selectZapStakeableBoostOrUndefined,
  selectZapUnstakeableBoostOrUndefined,
} from '../../selectors/boosts.ts';
import { selectVaultById, selectVaultUnderlyingVault } from '../../selectors/vaults.ts';
import { selectSwapAggregatorsExistForChain, selectZapByChainId } from '../../selectors/zap.ts';
import type { CrossChainRecoveryParams } from '../../reducers/wallet/transact-types.ts';
import type { BeefyState, BeefyStateFn } from '../../store/types.ts';
import { isDefined } from '../../utils/array-utils.ts';
import { getSwapAggregator } from '../instances.ts';
import * as cctp from './cctp/CCTPProvider.ts';
import {
  type AnyComposableStrategy,
  type IComposableStrategyStatic,
  type IComposerStrategyStatic,
  type IStrategy,
  isComposableStrategy,
  isZapTransactHelpers,
  type ChainTransactHelpers,
  type IZapStrategyStatic,
  type TransactHelpers,
  type ZapTransactHelpers,
} from './strategies/IStrategy.ts';
import {
  type AnyZapStrategyStatic,
  type ComposableStrategyId,
  type ComposerStrategyId,
  isBasicZapStrategyStatic,
  isComposableStrategyStatic,
  isComposerStrategyStatic,
  type StrategyIdToStatic,
  strategyLoadersById,
} from './strategies/strategies.ts';
import type {
  AnyStrategyId,
  StrategyIdToConfig,
  ZapStrategyConfig,
  ZapStrategyId,
} from './strategies/strategy-configs.ts';
import { CrossChainStrategy } from './strategies/cross-chain/CrossChainStrategy.ts';
import { VaultStrategy } from './strategies/vault/VaultStrategy.ts';
import { VaultToVaultSingleTokenStrategy } from './strategies/vault-to-vault/VaultToVaultSingleTokenStrategy.ts';
import { ChargeFeeStrategy } from './strategies/ChargeFeeStrategy.ts';
import { withBoost, withBoostShares } from './strategies/boost/BoostStrategy.ts';
import { isSerializableError } from './strategies/error.ts';
import {
  getRoutingTokensForChain,
  hasRoutingTokensForChain,
} from '../../../../config/vault-to-vault/routing-tokens.ts';
import { isVaultBlacklistedForV2V } from '../../../../config/vault-to-vault/blacklist.ts';
import { isTokenNative } from '../../entities/token.ts';
import { resolveOptionFeeCampaign } from './helpers/fee.ts';
import { filterGeoBlockedOptions } from './helpers/geo.ts';
import { boostedCounterpart } from './helpers/boost.ts';
import { filterUnpricedSwapOptions } from './helpers/unpriced.ts';
import {
  dropSingleIdentityOption,
  isSwaplessZapOption,
  isOptionFeeable,
} from './helpers/options.ts';
import {
  type DepositOption,
  type DepositQuote,
  type InputTokenAmount,
  type ITransactApi,
  type RecoveryQuote,
  type TransactOption,
  type TransactQuote,
  type WithdrawOption,
  type WithdrawQuote,
  isCrossChainOption,
  isVaultToVaultSingleTokenOption,
} from './transact-types.ts';
import { type VaultTypeFromVault } from './vaults/IVaultType.ts';
import { getVaultTypeBuilder } from './vaults/vaults.ts';

function maybeWrapFee(
  strategy: IStrategy,
  helpers: ZapTransactHelpers,
  chargesZapFee: boolean
): IStrategy {
  if (chargesZapFee && isComposableStrategy(strategy)) {
    return new ChargeFeeStrategy(strategy, helpers);
  }
  return strategy;
}

const optionStrategyKey = (option: TransactOption) =>
  option.boostId ? `${option.strategyId}:${option.boostId}` : option.strategyId;

type StrategyConstructorWithOptions<TId extends ZapStrategyId = ZapStrategyId> = {
  [K in TId]: {
    id: K;
    ctor: StrategyIdToStatic[K];
    options: StrategyIdToConfig<K>;
  };
}[TId];

type GenericStrategyConstructorWithOptions = {
  id: ZapStrategyId;
  ctor: AnyZapStrategyStatic;
  options: ZapStrategyConfig;
};

type ComposableStrategyConstructorWithOptions =
  StrategyConstructorWithOptions<ComposableStrategyId>;

export function isComposableStrategyConstructorWithOptions(
  strategy: GenericStrategyConstructorWithOptions
): strategy is ComposableStrategyConstructorWithOptions {
  return (
    isComposableStrategyStatic(strategy.ctor) &&
    strategy.id === strategy.ctor.id &&
    strategy.id === strategy.options.strategyId
  );
}

export class TransactApi implements ITransactApi {
  // Per-state cache: lets v2v dst enumeration share helpers across the ~hundreds of candidates.
  private helpersCache = new WeakMap<
    BeefyState,
    Map<VaultEntity['id'], Promise<Omit<TransactHelpers, 'getState'>>>
  >();

  async getHelpersForChain(
    chainId: ChainEntity['id'],
    getState: BeefyStateFn
  ): Promise<ChainTransactHelpers> {
    const state = getState();
    const zap = selectZapByChainId(state, chainId);
    if (!zap) {
      throw new Error(`No zap router configured for chain ${chainId}`);
    }

    const swapAggregator = await getSwapAggregator();

    return {
      zap,
      swapAggregator,
      getState,
    };
  }

  async getHelpersForVault(
    vaultId: VaultEntity['id'],
    getState: BeefyStateFn
  ): Promise<TransactHelpers> {
    const state = getState();
    let perState = this.helpersCache.get(state);
    if (!perState) {
      perState = new Map();
      this.helpersCache.set(state, perState);
    }
    let cached = perState.get(vaultId);
    if (!cached) {
      cached = (async () => {
        const vault = selectVaultById(state, vaultId);
        const vaultType = await this.getVaultTypeFor(vault, getState);
        const zap = selectZapByChainId(state, vault.chainId);
        const swapAggregator = await getSwapAggregator();
        return { vault, vaultType, zap, swapAggregator };
      })();
      perState.set(vaultId, cached);
    }
    const partial = await cached;
    return { ...partial, getState };
  }

  async fetchDepositOptionsFor(
    vaultId: VaultEntity['id'],
    getState: BeefyStateFn
  ): Promise<DepositOption[]> {
    const helpers = await this.getHelpersForVault(vaultId, getState);
    const { vaultType } = helpers;
    const options: DepositOption[] = [];

    let vaultDepositOption: DepositOption | undefined = await vaultType.fetchDepositOption();

    const zapStrategies = await this.getZapStrategiesForVault(helpers);
    if (zapStrategies.length) {
      const zapOptions = await Promise.allSettled(
        zapStrategies.map(zapStrategy => zapStrategy.fetchDepositOptions())
      );
      zapOptions.forEach((result, i) => {
        if (isFulfilledResult(result)) {
          if (result.value.length) {
            if (zapStrategies[i].disableVaultDeposit) {
              vaultDepositOption = undefined;
            }
            options.push(...result.value);
          }
        }
      });

      // Cross-chain deposit options
      if (
        !isVaultBlacklistedForV2V(helpers.vault.id) &&
        isZapTransactHelpers(helpers) &&
        cctp.isChainSupported(helpers.vault.chainId) &&
        this.anyComposableStrategyAcceptsUsdcDeposit(helpers, zapStrategies, zapOptions)
      ) {
        try {
          const xChainStrategy = new CrossChainStrategy({ strategyId: 'cross-chain' }, helpers);
          const xChainOptions = await xChainStrategy.fetchDepositOptions();
          options.push(...xChainOptions);
        } catch (err) {
          console.warn('Failed to load cross-chain deposit options:', err);
        }
      }

      // Same-chain v2v deposit options
      if (
        !isVaultBlacklistedForV2V(helpers.vault.id) &&
        isZapTransactHelpers(helpers) &&
        hasRoutingTokensForChain(helpers.vault.chainId) &&
        this.anyComposableStrategyAcceptsAnyRoutingDeposit(helpers, zapStrategies, zapOptions)
      ) {
        try {
          const v2vStrategy = new VaultToVaultSingleTokenStrategy(
            { strategyId: 'vault-to-vault-single-token' },
            helpers
          );
          options.push(...(await v2vStrategy.fetchDepositOptions()));
        } catch (err) {
          console.warn('Failed to load same-chain v2v deposit options:', err);
        }
      }
    }

    const state = getState();
    for (const option of options) {
      if (isOptionFeeable(option)) {
        option.feeCampaign = resolveOptionFeeCampaign(state, option);
      }
    }

    const allowedOptions = filterUnpricedSwapOptions(
      state,
      helpers.vault,
      filterGeoBlockedOptions(state, helpers.vault, options)
    );

    // if not disabled by a zap strategy, add the vault deposit option as the first item
    const deduped: DepositOption[] =
      vaultDepositOption ?
        [
          vaultDepositOption,
          ...dropSingleIdentityOption(allowedOptions, vaultDepositOption.inputs[0].address),
        ]
      : allowedOptions;

    return this.withBoostedCounterparts(
      selectZapStakeableBoostOrUndefined(state, helpers.vault.id),
      helpers,
      zapStrategies,
      deduped,
      strategy => strategy.fetchDepositOptions()
    );
  }

  // a boosted counterpart after every option the boost decorator can wrap;
  // the vault option's counterpart is the plain route as a zap (vault-identity), which is not configured per vault
  private async withBoostedCounterparts<T extends TransactOption>(
    boost: BoostPromoEntity | undefined,
    helpers: TransactHelpers,
    zapStrategies: IStrategy[],
    options: T[],
    fetchIdentityOptions: (strategy: IStrategy) => Promise<T[]>
  ): Promise<T[]> {
    if (!boost || !isStandardVault(helpers.vault) || !isZapTransactHelpers(helpers)) {
      return options;
    }
    const composableStrategyIds = new Set<string>(
      zapStrategies.filter(isComposableStrategy).map(strategy => strategy.id)
    );
    // cross-chain / v2v routes are composable by construction: their handlers only pick composable inner strategies
    const canBoost = (option: T) =>
      isCrossChainOption(option) ||
      isVaultToVaultSingleTokenOption(option) ||
      composableStrategyIds.has(option.strategyId);
    const identityOptions =
      options.some(option => option.strategyId === 'vault') ?
        await fetchIdentityOptions(
          await this.buildZapStrategy({ strategyId: 'vault-identity' }, helpers, false)
        )
      : [];

    return options.flatMap(option =>
      option.strategyId === 'vault' ?
        [option, ...identityOptions.map(identity => boostedCounterpart(identity, boost.id))]
      : canBoost(option) ? [option, boostedCounterpart(option, boost.id)]
      : [option]
    );
  }

  async fetchDepositQuotesFor(
    options: DepositOption[],
    amounts: InputTokenAmount[],
    getState: BeefyStateFn
  ): Promise<DepositQuote[]> {
    const vaultId = options[0].vaultId;
    const helpers = await this.getHelpersForVault(vaultId, getState);

    // Init each strategy (plain or boosted) at most once
    const keyedOptions = uniqBy(options, optionStrategyKey);
    const strategies = await Promise.all(
      keyedOptions.map(option => this.getStrategyForOption(option, helpers))
    );
    const strategiesById = Object.fromEntries(
      strategies.map((strategy, i) => [optionStrategyKey(keyedOptions[i]), strategy])
    );

    await Promise.allSettled(
      strategies.map(async strategy => {
        if (strategy.beforeQuote) {
          await strategy.beforeQuote();
        }
      })
    );

    const quotes = await Promise.allSettled(
      options.map(async option => {
        const strategy = strategiesById[optionStrategyKey(option)];
        const quote = await strategy.fetchDepositQuote(amounts, option);
        if (!quote) {
          throw new Error(`Strategy ${option.strategyId} failed to return quote`);
        }
        return quote;
      })
    );

    const [fulfilled, rejected] = partition(quotes, isFulfilledResult);
    const successfulQuotes = fulfilled
      .map(result => result.value)
      .filter(quote => !!quote)
      .flat();

    if (rejected.length > 0) {
      console.warn('fetchDepositQuotesFor had some rejections', rejected);
    }

    if (successfulQuotes.length > 0) {
      return successfulQuotes;
    }

    if (rejected.length > 0) {
      // prefer typed errors (e.g. CLM not calm / locked) so the UI shows its retry alert
      throw (rejected.find(r => isSerializableError(r.reason)) ?? rejected[0]).reason;
    }

    throw new Error('No quotes succeeded');
  }

  async fetchDepositStep(
    quote: TransactQuote,
    getState: BeefyStateFn,
    t: TFunction<Namespace>
  ): Promise<Step> {
    const helpers = await this.getHelpersForVault(quote.option.vaultId, getState);
    const strategy = await this.getStrategyForOption(quote.option, helpers);

    if (strategy.beforeStep) {
      await strategy.beforeStep();
    }

    const step = await strategy.fetchDepositStep(quote, t);

    return step;
  }

  async fetchWithdrawOptionsFor(
    vaultId: VaultEntity['id'],
    getState: BeefyStateFn
  ): Promise<WithdrawOption[]> {
    const helpers = await this.getHelpersForVault(vaultId, getState);
    const { vaultType } = helpers;
    const options: WithdrawOption[] = [];

    let vaultWithdrawOption: WithdrawOption | undefined = await vaultType.fetchWithdrawOption();

    const zapStrategies = await this.getZapStrategiesForVault(helpers);
    if (zapStrategies.length) {
      const zapOptions = await Promise.allSettled(
        zapStrategies.map(zapStrategy => zapStrategy.fetchWithdrawOptions())
      );
      zapOptions.forEach((result, i) => {
        if (isFulfilledResult(result)) {
          if (result.value.length) {
            if (zapStrategies[i].disableVaultWithdraw) {
              vaultWithdrawOption = undefined;
            }
            options.push(...result.value);
          }
        }
      });

      // Cross-chain withdraw options
      if (
        !isVaultBlacklistedForV2V(helpers.vault.id) &&
        isZapTransactHelpers(helpers) &&
        cctp.isChainSupported(helpers.vault.chainId) &&
        this.anyComposableStrategyAcceptsUsdcWithdraw(helpers, zapStrategies, zapOptions)
      ) {
        try {
          const xChainStrategy = new CrossChainStrategy({ strategyId: 'cross-chain' }, helpers);
          const xChainOptions = await xChainStrategy.fetchWithdrawOptions();
          options.push(...xChainOptions);
        } catch (err) {
          console.warn('Failed to load cross-chain withdraw options:', err);
        }
      }

      // Same-chain v2v withdraw options — disabled for the time being
      // if (
      //   !isVaultBlacklistedForV2V(helpers.vault.id) &&
      //   isZapTransactHelpers(helpers) &&
      //   hasRoutingTokensForChain(helpers.vault.chainId) &&
      //   this.anyComposableStrategyAcceptsAnyRoutingWithdraw(helpers, zapStrategies, zapOptions)
      // ) {
      //   try {
      //     const v2vStrategy = new VaultToVaultSingleTokenStrategy(
      //       { strategyId: 'vault-to-vault-single-token' },
      //       helpers
      //     );
      //     options.push(...(await v2vStrategy.fetchWithdrawOptions()));
      //   } catch (err) {
      //     console.warn('Failed to load same-chain v2v withdraw options:', err);
      //   }
      // }
    }

    const state = getState();
    for (const option of options) {
      if (isOptionFeeable(option)) {
        option.feeCampaign = resolveOptionFeeCampaign(state, option);
      }
    }

    const allowedOptions = filterUnpricedSwapOptions(
      state,
      helpers.vault,
      filterGeoBlockedOptions(state, helpers.vault, options)
    );

    // if not disabled by a zap strategy, add the vault withdraw option as the first item
    const deduped: WithdrawOption[] =
      vaultWithdrawOption ?
        [
          vaultWithdrawOption,
          ...dropSingleIdentityOption(allowedOptions, vaultWithdrawOption.inputs[0].address),
        ]
      : allowedOptions;

    return this.withBoostedCounterparts(
      selectZapUnstakeableBoostOrUndefined(state, helpers.vault.id),
      helpers,
      zapStrategies,
      deduped,
      strategy => strategy.fetchWithdrawOptions()
    );
  }

  async fetchWithdrawQuotesFor(
    options: WithdrawOption[],
    amounts: InputTokenAmount[],
    getState: BeefyStateFn
  ): Promise<WithdrawQuote[]> {
    const vaultId = options[0].vaultId;
    const helpers = await this.getHelpersForVault(vaultId, getState);

    // Init each strategy (plain or boosted) at most once
    const keyedOptions = uniqBy(options, optionStrategyKey);
    const strategies = await Promise.all(
      keyedOptions.map(option => this.getStrategyForOption(option, helpers))
    );
    const strategiesById = Object.fromEntries(
      strategies.map((strategy, i) => [optionStrategyKey(keyedOptions[i]), strategy])
    );

    await Promise.allSettled(
      strategies.map(async strategy => {
        if (strategy.beforeQuote) {
          await strategy.beforeQuote();
        }
      })
    );

    const quotes = await Promise.allSettled(
      options.map(option => {
        const strategy = strategiesById[optionStrategyKey(option)];
        return strategy.fetchWithdrawQuote(amounts, option);
      })
    );

    const [fulfilled, rejected] = partition(quotes, isFulfilledResult);
    const successfulQuotes = fulfilled
      .map(result => result.value)
      .filter(quote => !!quote)
      .flat();

    if (rejected.length > 0) {
      console.warn('fetchWithdrawQuotesFor had some rejections', rejected);
    }

    if (successfulQuotes.length > 0) {
      return successfulQuotes;
    }

    if (rejected.length > 0) {
      // prefer typed errors (e.g. CLM not calm / locked) so the UI shows its retry alert
      throw (rejected.find(r => isSerializableError(r.reason)) ?? rejected[0]).reason;
    }

    throw new Error('No quotes succeeded');
  }

  private async getVaultTypeFor<T extends VaultEntity>(
    vault: T,
    getState: BeefyStateFn
  ): Promise<VaultTypeFromVault<T>> {
    const builder = getVaultTypeBuilder(vault);
    if (!builder) {
      throw new Error(
        `Vault ${vault.id} has type "${vault.type}", but there is no vault type builder`
      );
    }

    const vaultType = await builder(vault, getState);
    if (!vaultType) {
      throw new Error(`Vault ${vault.id} has type "${vault.type}", but builder failed`);
    }

    return vaultType;
  }

  async fetchWithdrawStep(
    quote: TransactQuote,
    getState: BeefyStateFn,
    t: TFunction<Namespace>
  ): Promise<Step> {
    const helpers = await this.getHelpersForVault(quote.option.vaultId, getState);
    const strategy = await this.getStrategyForOption(quote.option, helpers);

    if (strategy.beforeStep) {
      await strategy.beforeStep();
    }

    const step = await strategy.fetchWithdrawStep(quote, t);
    return step;
  }

  async fetchVaultHasZap(vaultId: VaultEntity['id'], getState: BeefyStateFn): Promise<boolean> {
    const helpers = await this.getHelpersForVault(vaultId, getState);

    if (!helpers.vault.zaps || helpers.vault.zaps.length === 0) {
      return false;
    }

    // Cowcentrated like are marked as not having zap on chains with no aggregator
    // [even though CLM Pools technically have a zap from token0/1 in to RP]
    if (
      isCowcentratedLikeVault(helpers.vault) &&
      !selectSwapAggregatorsExistForChain(getState(), helpers.vault.chainId)
    ) {
      return false;
    }

    const zapStrategies = await this.getZapStrategiesForVault(helpers);
    if (!zapStrategies.length) {
      return false;
    }

    const options = await allFulfilled(
      zapStrategies.map(zapStrategy => zapStrategy.fetchDepositOptions())
    );

    return filterUnpricedSwapOptions(getState(), helpers.vault, options.flat()).length > 0;
  }

  async getZapStrategiesForVault(
    helpers: TransactHelpers,
    filter?: (zapConfig: ZapStrategyConfig) => boolean
  ): Promise<IStrategy[]> {
    return this.buildZapStrategiesForVault(helpers, true, filter);
  }

  // Inner/nested strategies (v2v + cross-chain handlers, eligibility probe) — fee-free, never wrapped.
  async getInnerZapStrategiesForVault(
    helpers: TransactHelpers,
    filter?: (zapConfig: ZapStrategyConfig) => boolean
  ): Promise<IStrategy[]> {
    return this.buildZapStrategiesForVault(helpers, false, filter);
  }

  private async buildZapStrategiesForVault(
    helpers: TransactHelpers,
    chargesZapFee: boolean,
    filter?: (zapConfig: ZapStrategyConfig) => boolean
  ): Promise<IStrategy[]> {
    const { vault } = helpers;

    if (!vault.zaps || vault.zaps.length === 0) {
      return [];
    }

    if (!isZapTransactHelpers(helpers)) {
      console.warn(`Vault ${vault.id} has zaps defined but ${vault.chainId} has no zap config`);
      return [];
    }

    const zaps = filter ? vault.zaps.filter(filter) : vault.zaps;
    if (zaps.length === 0) return [];

    const strategies = await Promise.all(
      zaps.map(async zapConfig => {
        if (!zapConfig.strategyId) {
          console.warn(`Vault ${vault.id} has a zap config but no strategyId specified`);
          return undefined;
        }

        try {
          return await this.buildZapStrategy(zapConfig, helpers, chargesZapFee);
        } catch (err: unknown) {
          console.error(
            `Vault ${vault.id} failed to build strategy "${zapConfig.strategyId}"`,
            err
          );
          return undefined;
        }
      })
    );

    return strategies.filter(isDefined);
  }

  private async getZapStrategyConstructorsForVault(
    helpers: TransactHelpers
  ): Promise<GenericStrategyConstructorWithOptions[]> {
    const { vault } = helpers;

    if (!vault.zaps || vault.zaps.length === 0) {
      return [];
    }

    if (!isZapTransactHelpers(helpers)) {
      console.warn(`Vault ${vault.id} has zaps defined but ${vault.chainId} has no zap config`);
      return [];
    }

    const strategyConstructors = await Promise.all(
      vault.zaps.map(async zapConfig => {
        if (!zapConfig.strategyId) {
          console.warn(`Vault ${vault.id} has a zap config but no strategyId specified`);
          return undefined;
        }

        const loader = strategyLoadersById[zapConfig.strategyId];
        if (!loader) {
          console.warn(
            `Vault ${vault.id} has a zap config with an unknown strategy "${zapConfig.strategyId}"`
          );
          return undefined;
        }

        try {
          const ctor = await loader();
          if (ctor.id !== zapConfig.strategyId) {
            console.error(
              `Constructor for "${zapConfig.strategyId}" has unexpected id "${ctor.id}"`
            );
            return undefined;
          }

          return {
            id: ctor.id,
            ctor,
            options: zapConfig as StrategyIdToConfig<typeof ctor.id>,
          } satisfies GenericStrategyConstructorWithOptions;
        } catch (err: unknown) {
          console.error(`Vault ${vault.id} failed to load strategy "${zapConfig.strategyId}"`, err);
          return undefined;
        }
      })
    );

    return strategyConstructors.filter(isDefined);
  }

  private async buildZapStrategy<T extends ZapStrategyConfig>(
    strategyConfig: T,
    helpers: ZapTransactHelpers,
    chargesZapFee: boolean
  ): Promise<IStrategy> {
    const loader = strategyLoadersById[strategyConfig.strategyId];
    if (!loader) {
      throw new Error(`Strategy "${strategyConfig.strategyId}" not found`);
    }

    const ctor = await loader();

    if (isComposerStrategyStatic(ctor)) {
      const underlyingStrategies = await this.getComposableStrategyForZap(helpers);
      const genericCtor = ctor as IComposerStrategyStatic;
      return maybeWrapFee(
        new genericCtor(
          strategyConfig as StrategyIdToConfig<ComposerStrategyId>,
          helpers,
          underlyingStrategies
        ),
        helpers,
        chargesZapFee
      );
    }

    if (isComposableStrategyStatic(ctor)) {
      const genericCtor = ctor as IComposableStrategyStatic;
      return maybeWrapFee(new genericCtor(strategyConfig, helpers), helpers, chargesZapFee);
    }

    if (isBasicZapStrategyStatic(ctor)) {
      const genericCtor = ctor as IZapStrategyStatic;
      return maybeWrapFee(new genericCtor(strategyConfig, helpers), helpers, chargesZapFee);
    }

    throw new Error(`Strategy "${strategyConfig.strategyId}" is an unknown type`);
  }

  private async getComposableStrategyForZap(
    helpers: ZapTransactHelpers
  ): Promise<AnyComposableStrategy[]> {
    const { getState, vault } = helpers;
    const underlyingVault = selectVaultUnderlyingVault(getState(), vault.id);
    const resolvedHelpers = await this.getHelpersForVault(underlyingVault.id, getState);
    if (!isZapTransactHelpers(resolvedHelpers)) {
      throw new Error(
        `Underlying vault ${underlyingVault.id} has no zap contract on chain ${underlyingVault.chainId}`
      );
    }
    // underlying strategies do the swaps, so they must use the composer's (possibly scoped) aggregator
    const underlyingHelpers: ZapTransactHelpers = {
      ...resolvedHelpers,
      swapAggregator: helpers.swapAggregator,
    };
    const underlyingStrategies = await this.getZapStrategyConstructorsForVault(underlyingHelpers);
    const composableUnderlyingStrategies = underlyingStrategies.filter(
      isComposableStrategyConstructorWithOptions
    );
    if (composableUnderlyingStrategies.length === 0) {
      throw new Error(
        `Underlying vault ${underlyingVault.id} of ${vault.id} has no composable strategies`
      );
    }

    return composableUnderlyingStrategies.map(s => {
      const ctor = s.ctor as new (
        options: ZapStrategyConfig,
        helpers: ZapTransactHelpers
      ) => AnyComposableStrategy;
      return new ctor(s.options, underlyingHelpers);
    });
  }

  /** the strategy for an option; a boosted option's route is wrapped to also stake into the boost */
  private async getStrategyForOption(
    option: TransactOption,
    helpers: TransactHelpers
  ): Promise<IStrategy> {
    if (!option.boostId || !isZapTransactHelpers(helpers)) {
      return this.getStrategyById(option.strategyId, helpers);
    }
    // only withdraw reads the share source; a deposit route is built the same way for uniformity
    const routeHelpers = withBoostShares(helpers, option.boostId);
    const strategy = await this.getStrategyById(option.strategyId, routeHelpers);
    // cross-chain / v2v orchestrator are not composable; their destination handler wraps instead
    return isComposableStrategy(strategy) ?
        withBoost(strategy, routeHelpers, option.boostId)
      : strategy;
  }

  private async getStrategyById(
    strategyId: AnyStrategyId,
    helpers: TransactHelpers
  ): Promise<IStrategy> {
    const { vault, vaultType } = helpers;

    if (strategyId === 'vault') {
      return new VaultStrategy(vaultType);
    }

    if (!isZapTransactHelpers(helpers)) {
      throw new Error(`Strategy "${strategyId}" requires zap contract`);
    }

    // Synthetic strategies that aren't stored in vault.zaps — instantiate inline
    if (strategyId === 'cross-chain' || strategyId === 'vault-to-vault-single-token') {
      return await this.buildZapStrategy({ strategyId }, helpers, true);
    }
    if (strategyId === 'vault-identity') {
      return await this.buildZapStrategy({ strategyId }, helpers, false);
    }

    if (!vault.zaps) {
      throw new Error(`Vault ${vault.id} has no zaps`);
    }

    const zap = vault.zaps.find(zap => zap.strategyId === strategyId);
    if (!zap) {
      throw new Error(`Vault ${vault.id} has no zap with strategy "${strategyId}"`);
    }

    return await this.buildZapStrategy(zap, helpers, true);
  }

  async fetchRecoveryQuote(
    recovery: CrossChainRecoveryParams,
    actualBridgedAmount: BigNumber,
    getState: BeefyStateFn,
    pageVaultId: VaultEntity['id']
  ): Promise<RecoveryQuote> {
    if (recovery.destHandlerKind === 'passthrough') {
      throw new Error('Passthrough withdraw recovery does not require a quote');
    }

    const helpers = await this.getHelpersForVault(pageVaultId, getState);
    if (!isZapTransactHelpers(helpers)) {
      throw new Error(`No zap router configured for vault ${pageVaultId}`);
    }
    const xChainStrategy = new CrossChainStrategy({ strategyId: 'cross-chain' }, helpers);
    const destChainHelpers = await this.getHelpersForChain(recovery.destChainId, getState);
    return xChainStrategy.fetchRecoveryQuote(recovery, actualBridgedAmount, destChainHelpers);
  }

  async fetchRecoveryStep(
    recovery: CrossChainRecoveryParams,
    quote: RecoveryQuote,
    opId: string,
    getState: BeefyStateFn,
    t: TFunction<Namespace>,
    pageVaultId: VaultEntity['id']
  ): Promise<Step> {
    if (recovery.destHandlerKind === 'passthrough') {
      throw new Error('Passthrough withdraw recovery does not require a step');
    }

    const helpers = await this.getHelpersForVault(pageVaultId, getState);
    if (!isZapTransactHelpers(helpers)) {
      throw new Error(`No zap router configured for vault ${pageVaultId}`);
    }
    const xChainStrategy = new CrossChainStrategy({ strategyId: 'cross-chain' }, helpers);
    const destChainHelpers = await this.getHelpersForChain(recovery.destChainId, getState);
    return xChainStrategy.fetchRecoveryStep(recovery, quote, destChainHelpers, opId, t);
  }

  private anyComposableStrategyAcceptsUsdcDeposit(
    helpers: ZapTransactHelpers,
    zapStrategies: IStrategy[],
    zapOptions: PromiseSettledResult<DepositOption[]>[]
  ): boolean {
    const state = helpers.getState();
    const destUSDC = cctp.getUSDCForChain(helpers.vault.chainId, state);
    const usdcAddr = destUSDC.address.toLowerCase();

    // Vault natively accepts USDC: any composable strategy can handle direct deposit
    if (helpers.vault.depositTokenAddress.toLowerCase() === usdcAddr) {
      return zapStrategies.some(
        (s, i) => isFulfilledResult(zapOptions[i]) && isComposableStrategy(s)
      );
    }

    for (let i = 0; i < zapStrategies.length; i++) {
      const result = zapOptions[i];
      if (!isFulfilledResult(result) || !isComposableStrategy(zapStrategies[i])) continue;
      if (
        result.value.some(
          o => o.inputs.length === 1 && o.inputs[0].address.toLowerCase() === usdcAddr
        )
      ) {
        return true;
      }
    }

    return false;
  }

  private anyComposableStrategyAcceptsUsdcWithdraw(
    helpers: ZapTransactHelpers,
    zapStrategies: IStrategy[],
    zapOptions: PromiseSettledResult<WithdrawOption[]>[]
  ): boolean {
    const state = helpers.getState();
    const destUSDC = cctp.getUSDCForChain(helpers.vault.chainId, state);
    const usdcAddr = destUSDC.address.toLowerCase();

    // Vault holds USDC: any composable strategy can withdraw to USDC
    if (helpers.vault.depositTokenAddress.toLowerCase() === usdcAddr) {
      return zapStrategies.some(
        (s, i) => isFulfilledResult(zapOptions[i]) && isComposableStrategy(s)
      );
    }

    for (let i = 0; i < zapStrategies.length; i++) {
      const result = zapOptions[i];
      if (!isFulfilledResult(result) || !isComposableStrategy(zapStrategies[i])) continue;
      if (
        result.value.some(
          o => o.wantedOutputs.length === 1 && o.wantedOutputs[0].address.toLowerCase() === usdcAddr
        )
      ) {
        return true;
      }
    }

    return false;
  }

  private anyComposableStrategyAcceptsAnyRoutingDeposit(
    helpers: ZapTransactHelpers,
    zapStrategies: IStrategy[],
    zapOptions: PromiseSettledResult<DepositOption[]>[]
  ): boolean {
    const state = helpers.getState();
    const routingTokens = getRoutingTokensForChain(helpers.vault.chainId, state);
    if (!routingTokens.length) return false;

    const vaultDepositAddr = helpers.vault.depositTokenAddress.toLowerCase();
    const routingAddrs = new Set(routingTokens.map(t => t.address.toLowerCase()));

    if (routingAddrs.has(vaultDepositAddr)) {
      return zapStrategies.some(
        (s, i) => isFulfilledResult(zapOptions[i]) && isComposableStrategy(s)
      );
    }

    for (let i = 0; i < zapStrategies.length; i++) {
      const result = zapOptions[i];
      if (!isFulfilledResult(result) || !isComposableStrategy(zapStrategies[i])) continue;
      if (
        result.value.some(
          o =>
            (isSwaplessZapOption(o) && !o.inputs.some(isTokenNative)) ||
            (o.inputs.length === 1 && routingAddrs.has(o.inputs[0].address.toLowerCase()))
        )
      ) {
        return true;
      }
    }

    return false;
  }

  // Same-chain v2v withdraw gate — disabled along with the call site above.
  // /**
  //  * At least one of the page vault's composable strategies must be able to emit
  //  * one of the chain's configured routing tokens, or any token directly, as a single output.
  //  */
  // private anyComposableStrategyAcceptsAnyRoutingWithdraw(
  //   helpers: ZapTransactHelpers,
  //   zapStrategies: IStrategy[],
  //   zapOptions: PromiseSettledResult<WithdrawOption[]>[]
  // ): boolean {
  //   const state = helpers.getState();
  //   const routingTokens = getRoutingTokensForChain(helpers.vault.chainId, state);
  //   if (!routingTokens.length) return false;
  //
  //   const vaultDepositAddr = helpers.vault.depositTokenAddress.toLowerCase();
  //   const routingAddrs = new Set(routingTokens.map(t => t.address.toLowerCase()));
  //
  //   if (routingAddrs.has(vaultDepositAddr)) {
  //     return zapStrategies.some(
  //       (s, i) => isFulfilledResult(zapOptions[i]) && isComposableStrategy(s)
  //     );
  //   }
  //
  //   for (let i = 0; i < zapStrategies.length; i++) {
  //     const result = zapOptions[i];
  //     if (!isFulfilledResult(result) || !isComposableStrategy(zapStrategies[i])) continue;
  //     if (
  //       result.value.some(
  //         o =>
  //           (isSwaplessZapOption(o) && !o.wantedOutputs.some(isTokenNative)) ||
  //           (o.wantedOutputs.length === 1 &&
  //             routingAddrs.has(o.wantedOutputs[0].address.toLowerCase()))
  //       )
  //     ) {
  //       return true;
  //     }
  //   }
  //
  //   return false;
  // }
}
