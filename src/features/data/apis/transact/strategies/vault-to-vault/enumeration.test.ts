import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenErc20 } from '../../../../entities/token.ts';
import type { BeefyState } from '../../../../store/types.ts';
import { baseUsdc, baseWeth, erc20Token } from '../../helpers/same-balance.test-helper.ts';
import type { IComposableStrategy } from '../IStrategy.ts';
import { enumerateSameChainDstCandidates, enumerateSameChainSrcCandidates } from './enumeration.ts';

const baseBtc = erc20Token(
  'base',
  'cbBTC',
  'cbBTC',
  '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
  8
);

type FakeVault = { id: string; chainId: string; status: string; type: string };

const { world } = vi.hoisted(() => ({
  world: {
    vaults: {} as Record<string, FakeVault>,
    strategies: {} as Record<string, unknown[]>,
    deposited: [] as string[],
    chainTokens: [] as unknown[],
    priority: [] as string[],
  },
}));

vi.mock('../../../../selectors/vaults.ts', () => ({
  selectVaultById: (_state: unknown, id: string) => world.vaults[id],
  selectVaultIdsByChainIdIncludingHidden: () => Object.keys(world.vaults),
}));
vi.mock('../../../../selectors/zap.ts', () => ({
  selectZapTokenScore: (_state: unknown, _chainId: string, tokenId: string) =>
    world.priority.includes(tokenId) ? 1 : 0,
}));
vi.mock('../../../../selectors/balance.ts', () => ({
  selectUserDepositedVaultIds: () => world.deposited,
}));
vi.mock('../../../../../../config/vault-to-vault/routing-tokens.ts', () => ({
  getRoutingTokensForChain: () => world.chainTokens,
}));
vi.mock('../../../../../../config/vault-to-vault/blacklist.ts', () => ({
  isVaultBlacklistedForV2V: () => false,
}));
vi.mock('../cross-chain/eligibility.ts', () => ({
  resolveComposableStrategies: async (id: string) => world.strategies[id] ?? [],
  userHasPositionIn: () => true,
}));

type FakeStrategy = {
  tokens: TokenErc20[];
  emits?: TokenErc20[];
  accepts?: TokenErc20[];
};

// by default a strategy can emit and accept exactly the tokens it declares
function fakeStrategy({ tokens, emits = tokens, accepts = tokens }: FakeStrategy) {
  return {
    getRoutingTokens: () => tokens,
    canEmitTokenAsWithdraw: async (token: TokenErc20) => emits.includes(token),
    canAcceptTokenAsDeposit: async (token: TokenErc20) => accepts.includes(token),
  } as unknown as IComposableStrategy;
}

function addVault(id: string, strategy?: FakeStrategy, overrides: Partial<FakeVault> = {}) {
  world.vaults[id] = { id, chainId: 'base', status: 'active', type: 'standard', ...overrides };
  world.strategies[id] = strategy ? [fakeStrategy(strategy)] : [];
}

const state = {} as BeefyState;
const srcCandidates = () => enumerateSameChainSrcCandidates('dest', state, '0xwallet');

beforeEach(() => {
  world.vaults = {};
  world.strategies = {};
  world.deposited = ['src'];
  world.chainTokens = [baseWeth];
  world.priority = [];
});

describe('enumerateSameChainSrcCandidates', () => {
  it('quotes the token both vaults hold against the chain token', async () => {
    addVault('dest', { tokens: [baseUsdc], accepts: [baseUsdc, baseWeth] });
    addVault('src', { tokens: [baseUsdc, baseBtc], emits: [baseUsdc, baseBtc, baseWeth] });

    expect(await srcCandidates()).toEqual([
      { vaultId: 'src', chainId: 'base', routingTokens: [baseUsdc, baseWeth] },
    ]);
  });

  it('prefers the shared token on the chain priority list', async () => {
    world.priority = [baseUsdc.id];
    addVault('dest', { tokens: [baseBtc, baseUsdc], accepts: [baseBtc, baseUsdc, baseWeth] });
    addVault('src', { tokens: [baseBtc, baseUsdc], emits: [baseBtc, baseUsdc, baseWeth] });

    const [candidate] = await srcCandidates();

    expect(candidate.routingTokens).toEqual([baseUsdc, baseWeth]);
  });

  it('quotes only the token itself when both vaults hold the same single token', async () => {
    addVault('dest', { tokens: [baseUsdc], accepts: [baseUsdc, baseWeth] });
    addVault('src', { tokens: [baseUsdc], emits: [baseUsdc, baseWeth] });

    const [candidate] = await srcCandidates();

    expect(candidate.routingTokens).toEqual([baseUsdc]);
  });

  it('lists a source that only the chain token can route', async () => {
    addVault('dest', { tokens: [baseUsdc, baseBtc], accepts: [baseWeth] });
    addVault('src', { tokens: [baseUsdc, baseBtc], emits: [baseWeth] });

    const [candidate] = await srcCandidates();

    expect(candidate.routingTokens).toEqual([baseWeth]);
  });

  it('lists a shared-token route when the chain token does not resolve', async () => {
    world.chainTokens = [];
    addVault('dest', { tokens: [baseUsdc, baseBtc] });
    addVault('src', { tokens: [baseUsdc, baseBtc] });

    const [candidate] = await srcCandidates();

    expect(candidate.routingTokens).toEqual([baseUsdc, baseBtc]);
  });

  it('skips a source whose strategy will not emit its own deposit token', async () => {
    addVault('dest', { tokens: [baseWeth] });
    addVault('src', { tokens: [baseWeth], emits: [] });

    expect(await srcCandidates()).toEqual([]);
  });

  it('skips a source with no composable strategy', async () => {
    addVault('dest', { tokens: [baseWeth] });
    addVault('src');

    expect(await srcCandidates()).toEqual([]);
  });

  it('returns nothing when the page vault has no composable strategy', async () => {
    addVault('dest');
    addVault('src', { tokens: [baseWeth] });

    expect(await srcCandidates()).toEqual([]);
  });

  it('returns nothing when the page vault is retired', async () => {
    addVault('dest', { tokens: [baseWeth] }, { status: 'eol' });
    addVault('src', { tokens: [baseWeth] });

    expect(await srcCandidates()).toEqual([]);
  });

  it('still lists a retired vault as a source', async () => {
    addVault('dest', { tokens: [baseWeth] });
    addVault('src', { tokens: [baseWeth] }, { status: 'eol' });

    expect((await srcCandidates()).map(candidate => candidate.vaultId)).toEqual(['src']);
  });

  it('ignores vaults on other chains and the page vault itself', async () => {
    world.deposited = ['dest', 'elsewhere', 'src'];
    addVault('dest', { tokens: [baseWeth] });
    addVault('elsewhere', { tokens: [baseWeth] }, { chainId: 'arc' });
    addVault('src', { tokens: [baseWeth] });

    expect((await srcCandidates()).map(candidate => candidate.vaultId)).toEqual(['src']);
  });
});

describe('enumerateSameChainDstCandidates', () => {
  it('offers active vaults the page vault can route into, never a plain CLM', async () => {
    addVault('page', { tokens: [baseUsdc] });
    addVault('active', { tokens: [baseUsdc] });
    addVault('retired', { tokens: [baseUsdc] }, { status: 'eol' });
    addVault('clm', { tokens: [baseUsdc] }, { type: 'cowcentrated' });

    const candidates = await enumerateSameChainDstCandidates('page', state);

    expect(candidates).toEqual([{ vaultId: 'active', chainId: 'base', routingTokens: [baseUsdc] }]);
  });

  it('checks the page vault as the source and the other vault as the destination', async () => {
    addVault('page', { tokens: [baseUsdc], emits: [baseUsdc], accepts: [] });
    addVault('other', { tokens: [baseUsdc], emits: [], accepts: [baseUsdc] });

    const [candidate] = await enumerateSameChainDstCandidates('page', state);

    expect(candidate.routingTokens).toEqual([baseUsdc]);
  });
});
