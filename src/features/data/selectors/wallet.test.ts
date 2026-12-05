import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WalletOption } from '../apis/wallet/registry-types.ts';
import type { ChainEntity } from '../entities/chain.ts';
import { walletSlice } from '../reducers/wallet/wallet.ts';
import type { WalletState } from '../reducers/wallet/wallet-types.ts';
import type { BeefyState } from '../store/types.ts';
import {
  selectCurrentChainId,
  selectIsBalanceHidden,
  selectIsUnsupportedChain,
  selectIsWalletConnected,
  selectIsWalletKnown,
  selectIsWalletReconnecting,
  selectSavedWalletId,
  selectWalletAddress,
  selectWalletAddressIfKnown,
  selectWalletAddressOrThrow,
  selectWalletListSections,
  selectWalletModal,
  selectWalletOptions,
  selectWalletOptionsStatus,
} from './wallet.ts';

const ALICE = '0x2AC513Bc6432063B391E5b12F04eAba71Aaf30dC';
const VIEWED = '0x451391ec8f8B4dEf10E5d8dd0e148A2D2Dd38160';

const METAMASK = 'eip6963:io.metamask';
const RABBY = 'eip6963:io.rabby';
const WALLETCONNECT = 'wc:walletconnect';
const BROWSER_WALLET = 'injected:browser';

const OPTIONS: WalletOption[] = [METAMASK, RABBY, WALLETCONNECT, BROWSER_WALLET].map(id => ({
  id,
  name: id,
  icon: `${id}.svg`,
  connect: 'external',
  installed: true,
  install: [],
  providedByEnvironment: id !== WALLETCONNECT,
}));

function stateWith(wallet: Partial<WalletState>): BeefyState {
  return {
    user: {
      wallet: {
        ...walletSlice.reducer(undefined, { type: '@@test/init' }),
        options: { status: 'ready', list: OPTIONS },
        ...wallet,
      },
    },
  } as unknown as BeefyState;
}

function active(chainId: ChainEntity['id'] | null): NonNullable<WalletState['active']> {
  return { walletId: METAMASK, address: ALICE, networkChainId: chainId ? 56 : 999, chainId };
}

beforeEach(() => {
  vi.stubGlobal('window', { location: { search: '', hostname: 'localhost' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('existing selectors for equivalent state', () => {
  it('report nothing known while disconnected', () => {
    const state = stateWith({});
    expect(selectWalletAddress(state)).toBeUndefined();
    expect(selectWalletAddressIfKnown(state)).toBeUndefined();
    expect(selectIsWalletKnown(state)).toBe(false);
    expect(selectIsWalletConnected(state)).toBe(false);
    expect(selectCurrentChainId(state)).toBeNull();
    expect(() => selectWalletAddressOrThrow(state)).toThrow('Wallet address not known');
    expect(selectIsBalanceHidden(state)).toBe(false);
  });

  it('report the address and chain while connected', () => {
    const state = stateWith({ address: ALICE, active: active('bsc') });
    expect(selectWalletAddress(state)).toBe(ALICE);
    expect(selectWalletAddressIfKnown(state)).toBe(ALICE);
    expect(selectIsWalletKnown(state)).toBe(true);
    expect(selectIsWalletConnected(state)).toBe(true);
    expect(selectCurrentChainId(state)).toBe('bsc');
    expect(selectWalletAddressOrThrow(state)).toBe(ALICE);
  });

  it('report a connected wallet with no chain on an unsupported network', () => {
    const state = stateWith({ address: ALICE, active: active(null) });
    expect(selectIsWalletConnected(state)).toBe(true);
    expect(selectCurrentChainId(state)).toBeNull();
  });

  it('report a known address that is not connected', () => {
    const state = stateWith({ address: ALICE, active: null });
    expect(selectWalletAddress(state)).toBe(ALICE);
    expect(selectIsWalletKnown(state)).toBe(true);
    expect(selectIsWalletConnected(state)).toBe(false);
    expect(selectCurrentChainId(state)).toBeNull();
  });

  it('report hidden balances', () => {
    expect(selectIsBalanceHidden(stateWith({ hideBalance: true }))).toBe(true);
  });
});

describe('selectWalletAddress', () => {
  it('applies the view-as override to the raw stored address', async () => {
    vi.resetModules();
    vi.stubGlobal('window', {
      location: { search: `?__view_as=${VIEWED}`, hostname: 'localhost' },
    });
    const { selectWalletAddress: select } = await import('./wallet.ts');
    const state = stateWith({ address: ALICE, active: active('bsc') });

    expect(state.user.wallet.address).toBe(ALICE);
    expect(select(state)).toBe(VIEWED);
  });
});

describe('selectWalletOptions', () => {
  it('keeps the list order without a saved wallet', () => {
    expect(selectWalletOptions(stateWith({})).map(({ id }) => id)).toStrictEqual([
      METAMASK,
      RABBY,
      WALLETCONNECT,
      BROWSER_WALLET,
    ]);
  });

  it.each([
    { saved: WALLETCONNECT, order: [WALLETCONNECT, METAMASK, RABBY, BROWSER_WALLET] },
    { saved: BROWSER_WALLET, order: [BROWSER_WALLET, METAMASK, RABBY, WALLETCONNECT] },
    { saved: METAMASK, order: [METAMASK, RABBY, WALLETCONNECT, BROWSER_WALLET] },
  ])('puts the saved $saved first', ({ saved, order }) => {
    const state = stateWith({ autoConnect: { mode: 'wallet', walletId: saved } });
    expect(selectWalletOptions(state).map(({ id }) => id)).toStrictEqual(order);
  });

  it('keeps the list order when the saved wallet is not listed', () => {
    const state = stateWith({ autoConnect: { mode: 'wallet', walletId: 'eip6963:com.gone' } });
    expect(selectWalletOptions(state)).toStrictEqual(OPTIONS);
  });

  it('returns the same array for the same list and saved wallet', () => {
    const state = stateWith({ autoConnect: { mode: 'wallet', walletId: RABBY } });
    expect(selectWalletOptions(state)).toBe(selectWalletOptions({ ...state }));
  });
});

describe('selectWalletListSections', () => {
  const TRUST: WalletOption = { ...OPTIONS[2], id: 'wc:trust', name: 'Trust', group: 'more' };
  const SAFE: WalletOption = { ...OPTIONS[2], id: 'wc:safe', name: 'Safe', group: 'more' };
  const LIST = [OPTIONS[0], TRUST, OPTIONS[2], SAFE];

  function sections(wallet: Partial<WalletState>) {
    const { options, groups } = selectWalletListSections(
      stateWith({ options: { status: 'ready', list: LIST }, ...wallet })
    );
    return {
      options: options.map(({ id }) => id),
      groups: groups.map(group => ({ ...group, options: group.options.map(({ id }) => id) })),
    };
  }

  it('lists the ungrouped options, then each group with its options, in list order', () => {
    expect(sections({})).toStrictEqual({
      options: [METAMASK, WALLETCONNECT],
      groups: [{ id: 'more', label: 'WalletModal-Group-More', options: ['wc:trust', 'wc:safe'] }],
    });
  });

  it('lists the saved wallet first, outside its group', () => {
    expect(sections({ autoConnect: { mode: 'wallet', walletId: 'wc:safe' } })).toStrictEqual({
      options: ['wc:safe', METAMASK, WALLETCONNECT],
      groups: [{ id: 'more', label: 'WalletModal-Group-More', options: ['wc:trust'] }],
    });
  });

  it('leaves out a group with no options', () => {
    expect(sections({ options: { status: 'ready', list: OPTIONS } }).groups).toStrictEqual([]);
  });

  it('returns the same sections for the same list and saved wallet', () => {
    const state = stateWith({ options: { status: 'ready', list: LIST } });
    expect(selectWalletListSections(state)).toBe(selectWalletListSections({ ...state }));
  });
});

describe('new selectors', () => {
  it('select the modal and the options status', () => {
    const modal: WalletState['modal'] = { step: 'list' };
    const state = stateWith({ modal, options: { status: 'failed', list: [] } });
    expect(selectWalletModal(state)).toBe(modal);
    expect(selectWalletOptionsStatus(state)).toBe('failed');
  });

  it('report a pending reconnect', () => {
    expect(selectIsWalletReconnecting(stateWith({}))).toBe(false);
    expect(
      selectIsWalletReconnecting(
        stateWith({ reconnect: { status: 'pending', walletId: METAMASK } })
      )
    ).toBe(true);
  });

  it('report an unsupported chain only for an active connection without a chain', () => {
    expect(selectIsUnsupportedChain(stateWith({}))).toBe(false);
    expect(selectIsUnsupportedChain(stateWith({ active: active('bsc') }))).toBe(false);
    expect(selectIsUnsupportedChain(stateWith({ active: active(null) }))).toBe(true);
  });

  it('report the saved wallet only in wallet mode', () => {
    expect(selectSavedWalletId(stateWith({}))).toBeUndefined();
    expect(selectSavedWalletId(stateWith({ autoConnect: { mode: 'off' } }))).toBeUndefined();
    expect(
      selectSavedWalletId(stateWith({ autoConnect: { mode: 'wallet', walletId: RABBY } }))
    ).toBe(RABBY);
  });
});
