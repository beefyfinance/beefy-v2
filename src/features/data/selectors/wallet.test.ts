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
  selectWalletOptionById,
  selectWalletOptionsStatus,
  selectWalletPlatform,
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
        options: { status: 'ready', list: OPTIONS, platform: 'desktop' },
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

describe('selectWalletListSections', () => {
  const NOT_INSTALLED = { installed: false, providedByEnvironment: false } as const;
  const GENERIC: WalletOption = { ...OPTIONS[2], ...NOT_INSTALLED, connect: 'qr' };
  const TRUST: WalletOption = { ...GENERIC, id: 'wc:trust', name: 'Trust', group: 'more' };
  const SAFE: WalletOption = { ...GENERIC, id: 'wc:safe', name: 'Safe', group: 'more' };
  const POPUP: WalletOption = { ...GENERIC, id: 'popup', name: 'Popup', connect: 'popup' };
  const LIST = [OPTIONS[0], TRUST, GENERIC, OPTIONS[1], SAFE, POPUP];

  function sections(wallet: Partial<WalletState>) {
    const { lastUsed, detected, other, more } = selectWalletListSections(
      stateWith({ options: { status: 'ready', list: LIST, platform: 'desktop' }, ...wallet })
    );
    const ids = (options: WalletOption[]) => options.map(({ id }) => id);
    return { lastUsed: lastUsed?.id, detected: ids(detected), other: ids(other), more: ids(more) };
  }

  it('splits the options into detected, other and grouped, in list order', () => {
    expect(sections({})).toStrictEqual({
      lastUsed: undefined,
      detected: [METAMASK, RABBY],
      other: [WALLETCONNECT, 'popup'],
      more: ['wc:trust', 'wc:safe'],
    });
  });

  it.each([
    { saved: RABBY, section: 'detected' },
    { saved: 'popup', section: 'other' },
    { saved: 'wc:safe', section: 'more' },
  ] as const)('takes the saved $saved out of $section as the last used', ({ saved, section }) => {
    const result = sections({ autoConnect: { mode: 'wallet', walletId: saved } });
    expect(result.lastUsed).toBe(saved);
    expect(result[section]).not.toContain(saved);
  });

  it('has no last used when the saved wallet is not listed', () => {
    expect(
      sections({ autoConnect: { mode: 'wallet', walletId: 'eip6963:com.gone' } }).lastUsed
    ).toBeUndefined();
  });

  it('returns the same sections for the same list and saved wallet', () => {
    const state = stateWith({ options: { status: 'ready', list: LIST, platform: 'desktop' } });
    expect(selectWalletListSections(state)).toBe(selectWalletListSections({ ...state }));
  });
});

describe('new selectors', () => {
  it('select the modal and the options status', () => {
    const modal: WalletState['modal'] = { step: 'list' };
    const state = stateWith({
      modal,
      options: { status: 'failed', list: [], platform: 'desktop' },
    });
    expect(selectWalletModal(state)).toBe(modal);
    expect(selectWalletOptionsStatus(state)).toBe('failed');
  });

  it('select the platform and an option by id', () => {
    const state = stateWith({ options: { status: 'ready', list: OPTIONS, platform: 'mobile' } });
    expect(selectWalletPlatform(state)).toBe('mobile');
    expect(selectWalletOptionById(state, RABBY)).toBe(OPTIONS[1]);
    expect(selectWalletOptionById(state, 'eip6963:com.gone')).toBeUndefined();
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
