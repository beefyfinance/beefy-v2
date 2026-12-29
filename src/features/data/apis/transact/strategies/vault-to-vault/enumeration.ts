import { isVaultBlacklistedForV2V } from '../../../../../../config/vault-to-vault/blacklist.ts';
import { getRoutingTokensForChain } from '../../../../../../config/vault-to-vault/routing-tokens.ts';
import {
  allFulfilled,
  isFulfilledResult,
  isRejectedResult,
} from '../../../../../../helpers/promises.ts';
import type { ChainEntity } from '../../../../entities/chain.ts';
import { isTokenEqual, isTokenErc20, type TokenErc20 } from '../../../../entities/token.ts';
import { isVaultActive, type VaultEntity } from '../../../../entities/vault.ts';
import { selectUserDepositedVaultIds } from '../../../../selectors/balance.ts';
import {
  selectVaultById,
  selectVaultIdsByChainIdIncludingHidden,
} from '../../../../selectors/vaults.ts';
import { selectZapTokenScore } from '../../../../selectors/zap.ts';
import type { BeefyState } from '../../../../store/types.ts';
import { uniqueTokens } from '../../helpers/tokens.ts';
import { resolveComposableStrategies, userHasPositionIn } from '../cross-chain/eligibility.ts';
import type { IComposableStrategy } from '../IStrategy.ts';
import { selectRoutingTokens } from './candidates.ts';

export type SameChainVaultCandidate = {
  vaultId: VaultEntity['id'];
  chainId: ChainEntity['id'];
  routingTokens: TokenErc20[];
};

type RoutingSide = {
  strategies: IComposableStrategy[];
  tokens: TokenErc20[];
};

type TokenCheck = (token: TokenErc20) => Promise<boolean>;

export async function enumerateSameChainSrcCandidates(
  destVaultId: VaultEntity['id'],
  state: BeefyState,
  walletAddress: string | undefined
): Promise<SameChainVaultCandidate[]> {
  if (!walletAddress) return [];
  const destVault = selectVaultById(state, destVaultId);
  if (!destVault || !isVaultActive(destVault)) return [];

  const srcVaultIds = selectUserDepositedVaultIds(state, walletAddress).filter(vaultId => {
    if (vaultId === destVaultId || isVaultBlacklistedForV2V(vaultId)) return false;
    const vault = selectVaultById(state, vaultId);
    return (
      !!vault &&
      vault.chainId === destVault.chainId &&
      userHasPositionIn(vaultId, state, walletAddress)
    );
  });

  return enumerateRoutableVaults(destVault, srcVaultIds, state, 'dst');
}

export async function enumerateSameChainDstCandidates(
  srcVaultId: VaultEntity['id'],
  state: BeefyState
): Promise<SameChainVaultCandidate[]> {
  const srcVault = selectVaultById(state, srcVaultId);
  if (!srcVault) return [];

  const destVaultIds = selectVaultIdsByChainIdIncludingHidden(state, srcVault.chainId).filter(
    vaultId => {
      if (vaultId === srcVaultId || isVaultBlacklistedForV2V(vaultId)) return false;
      const vault = selectVaultById(state, vaultId);
      // Plain CLMs are not v2v destinations: deposit goes through gov/vault-composer wrappers instead.
      return !!vault && isVaultActive(vault) && vault.type !== 'cowcentrated';
    }
  );

  return enumerateRoutableVaults(srcVault, destVaultIds, state, 'src');
}

// the page vault is one fixed side of every pair; `pageSide` says which
async function enumerateRoutableVaults(
  pageVault: VaultEntity,
  otherVaultIds: VaultEntity['id'][],
  state: BeefyState,
  pageSide: 'src' | 'dst'
): Promise<SameChainVaultCandidate[]> {
  const page = await resolveRoutingSide(pageVault.id, state);
  if (!page.strategies.length) return [];

  const chainTokens = getRoutingTokensForChain(pageVault.chainId, state).filter(isTokenErc20);
  const pageCheck = memoizeByToken(pageSide === 'src' ? canEmit(page) : canAccept(page));

  const results = await Promise.allSettled(
    otherVaultIds.map(async (vaultId): Promise<SameChainVaultCandidate | undefined> => {
      const other = await resolveRoutingSide(vaultId, state);
      if (!other.strategies.length) return undefined;

      const [src, dst] = pageSide === 'src' ? [page, other] : [other, page];
      const otherCheck = pageSide === 'src' ? canAccept(other) : canEmit(other);
      const tokens = uniqueTokens([...src.tokens, ...dst.tokens, ...chainTokens]);
      const verdicts = await Promise.all(
        tokens.map(async token => (await pageCheck(token)) && (await otherCheck(token)))
      );
      const eligible = tokens.filter((_, i) => verdicts[i]);
      const routingTokens = selectRoutingTokens({
        src: src.tokens,
        dst: dst.tokens,
        chainTokens,
        isEligible: token => eligible.some(e => isTokenEqual(e, token)),
        isPriority: token => selectZapTokenScore(state, token.chainId, token.id) > 0,
      });
      if (!routingTokens.length) return undefined;

      return { vaultId, chainId: pageVault.chainId, routingTokens };
    })
  );

  const rejected = results.flatMap((result, i) =>
    isRejectedResult(result) ? [{ vaultId: otherVaultIds[i], reason: result.reason }] : []
  );
  if (rejected.length) {
    console.warn(
      `[v2v/enumerate] ${rejected.length}/${otherVaultIds.length} rejected for ${pageVault.id}`,
      rejected
    );
  }
  return results.flatMap(result =>
    isFulfilledResult(result) && result.value ? [result.value] : []
  );
}

async function resolveRoutingSide(
  vaultId: VaultEntity['id'],
  state: BeefyState
): Promise<RoutingSide> {
  const strategies = await resolveComposableStrategies(vaultId, state);
  return {
    strategies,
    tokens: uniqueTokens(strategies.flatMap(strategy => [...strategy.getRoutingTokens()])),
  };
}

// asks the strategies themselves, so a leg a strategy has disabled is never reported as available
function canEmit({ strategies }: RoutingSide): TokenCheck {
  return async token =>
    (await allFulfilled(strategies.map(s => s.canEmitTokenAsWithdraw(token)))).some(Boolean);
}

function canAccept({ strategies }: RoutingSide): TokenCheck {
  return async token =>
    (await allFulfilled(strategies.map(s => s.canAcceptTokenAsDeposit(token)))).some(Boolean);
}

function memoizeByToken(check: TokenCheck): TokenCheck {
  const cache = new Map<string, Promise<boolean>>();
  return token => {
    const key = token.address.toLowerCase();
    let verdict = cache.get(key);
    if (!verdict) {
      verdict = check(token);
      cache.set(key, verdict);
    }
    return verdict;
  };
}
