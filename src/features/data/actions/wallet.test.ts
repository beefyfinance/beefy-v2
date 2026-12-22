// @vitest-environment happy-dom
import { SwitchChainNotSupportedError } from '@wagmi/core';
import { REHYDRATE } from 'redux-persist';
import type { Address } from 'viem';
import { UserRejectedRequestError } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_CONNECT_STORAGE_KEY } from '../apis/wallet/auto-connect-storage.ts';
import type {
  AutoConnect,
  IWalletConnectionApi,
  WalletConnectionOptions,
  WalletConnectionSummary,
} from '../apis/wallet/connection-types.ts';
import type { WalletOption } from '../apis/wallet/registry-types.ts';
import type { ChainEntity } from '../entities/chain.ts';
import type { ListenerTestStore } from '../middlewares/listener-store.test-helper.ts';
import { createListenerTestStore } from '../middlewares/listener-store.test-helper.ts';
import { addWalletListeners } from '../middlewares/wallet.ts';
import {
  walletAutoConnectLoaded,
  walletConnectionsChanged,
  walletConnectProgress,
  walletModalOpened,
  walletOptionsChanged,
  walletPendingConnectRestored,
  walletReconnectFallback,
  walletReconnectStatus,
} from '../reducers/wallet/wallet.ts';
import {
  askForNetworkChange,
  askForWalletConnection,
  doDisconnectWallet,
  initWallet,
  tryToAutoReconnect,
  walletConnectTo,
  walletModalBack,
  walletModalClose,
} from './wallet.ts';

const { getWalletConnectionApi } = vi.hoisted(() => ({
  getWalletConnectionApi:
    vi.fn<(options?: WalletConnectionOptions) => Promise<IWalletConnectionApi>>(),
}));

vi.mock('../apis/instances.ts', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getWalletConnectionApi,
}));

const ALICE: Address = '0xaaaa00000000000000000000000000000000000a';
const BOB: Address = '0xbbbb00000000000000000000000000000000000b';
const METAMASK = 'eip6963:io.metamask';
const WALLETCONNECT = 'wc:walletconnect';

const OPTIONS: WalletOption[] = [METAMASK, WALLETCONNECT].map(id => ({
  id,
  name: `${id} name`,
  icon: `${id}.svg`,
  connect: id === METAMASK ? 'external' : 'qr',
  installed: id === METAMASK,
  providedByEnvironment: id === METAMASK,
}));

function connection(walletId: string, account: Address): WalletConnectionSummary {
  return {
    walletId,
    accounts: [account],
    networkChainId: 1,
    chainId: 'ethereum',
    providedByEnvironment: walletId === METAMASK,
  };
}

function createFakeApi() {
  return {
    reconnect: vi.fn(async () => {}),
    connect: vi.fn<(walletId: string, requestId: string) => void>(),
    cancel: vi.fn<(requestId: string) => void>(),
    disconnect: vi.fn(async (_walletId: string) => {}),
    switchChain: vi.fn(async (_chainId: string) => {}),
    getConnectedViemClient: vi.fn(),
    withProviderWrapper: vi.fn(),
  };
}

let api: ReturnType<typeof createFakeApi>;
let options: WalletConnectionOptions | undefined;
let app: ListenerTestStore;

function wallet() {
  return app.store.getState().user.wallet;
}

async function flush() {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

function rehydrate() {
  app.store.dispatch({ type: REHYDRATE, key: 'wallet' });
}

async function connectedTo(walletId: string, account: Address) {
  app.store.dispatch(walletOptionsChanged({ status: 'ready', list: OPTIONS, platform: 'desktop' }));
  app.store.dispatch(walletAutoConnectLoaded({ mode: 'wallet', walletId }));
  app.store.dispatch(walletConnectionsChanged([connection(walletId, account)]));
  await flush();
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  api = createFakeApi();
  options = undefined;
  getWalletConnectionApi.mockReset();
  getWalletConnectionApi.mockImplementation(async initializer => {
    options ??= initializer;
    return api as unknown as IWalletConnectionApi;
  });
  app = createListenerTestStore({ listeners: [addWalletListeners] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('initWallet', () => {
  it('loads autoConnect from storage before creating the API', async () => {
    const stored: AutoConnect = { mode: 'wallet', walletId: WALLETCONNECT };
    localStorage.setItem(AUTO_CONNECT_STORAGE_KEY, JSON.stringify(stored));
    let atCreation: AutoConnect | undefined;
    getWalletConnectionApi.mockImplementation(async initializer => {
      atCreation = wallet().autoConnect;
      options ??= initializer;
      return api as unknown as IWalletConnectionApi;
    });

    await app.store.dispatch(initWallet());

    expect(atCreation).toStrictEqual(stored);
    expect(wallet().autoConnect).toStrictEqual(stored);
  });

  it('creates the API with the chains', async () => {
    const ethereum = { id: 'ethereum', networkChainId: 1 } as ChainEntity;
    app = createListenerTestStore({
      listeners: [addWalletListeners],
      prepare: state => ({
        ...state,
        entities: {
          ...state.entities,
          chains: {
            ...state.entities.chains,
            byId: { ethereum },
            allIds: ['ethereum'],
          },
        },
      }),
    });

    await app.store.dispatch(initWallet());

    expect(getWalletConnectionApi).toHaveBeenCalledTimes(1);
    expect(options?.chains).toStrictEqual([ethereum]);
  });

  it('maps every API callback to its slice action', async () => {
    await app.store.dispatch(initWallet());
    const callbacks = options!;
    app.actions.length = 0;

    callbacks.onOptionsChanged('ready', OPTIONS, 'mobile');
    callbacks.onConnectionsChanged([connection(METAMASK, ALICE)]);
    callbacks.onConnectProgress('request-1', { stage: 'connecting' });
    callbacks.onReconnectStatus({ status: 'pending', walletId: METAMASK });
    callbacks.onReconnectFallback({ mode: 'off' });
    callbacks.onPendingConnectRestored(WALLETCONNECT);

    expect(app.dispatched(walletOptionsChanged).map(({ payload }) => payload)).toStrictEqual([
      { status: 'ready', list: OPTIONS, platform: 'mobile' },
    ]);
    expect(app.dispatched(walletConnectionsChanged).map(({ payload }) => payload)).toStrictEqual([
      [connection(METAMASK, ALICE)],
    ]);
    expect(app.dispatched(walletConnectProgress).map(({ payload }) => payload)).toStrictEqual([
      { requestId: 'request-1', stage: { stage: 'connecting' } },
    ]);
    expect(app.dispatched(walletReconnectStatus).map(({ payload }) => payload)).toStrictEqual([
      { status: 'pending', walletId: METAMASK },
    ]);
    expect(app.dispatched(walletReconnectFallback).map(({ payload }) => payload)).toStrictEqual([
      { from: { mode: 'off' } },
    ]);
    expect(
      app.dispatched(walletPendingConnectRestored).map(({ payload }) => payload)
    ).toStrictEqual([WALLETCONNECT]);
  });

  it('reads the active wallet and autoConnect from the store at call time', async () => {
    await app.store.dispatch(initWallet());
    const callbacks = options!;
    expect(callbacks.getActiveWalletId()).toBeUndefined();

    await connectedTo(WALLETCONNECT, BOB);

    expect(callbacks.getActiveWalletId()).toBe(WALLETCONNECT);
    expect(callbacks.getAutoConnect()).toStrictEqual({ mode: 'wallet', walletId: WALLETCONNECT });
  });

  it('marks the wallet options failed when the API cannot be created', async () => {
    getWalletConnectionApi.mockRejectedValue(
      new TypeError('Failed to fetch dynamically imported module')
    );

    const result = await app.store.dispatch(initWallet());

    expect(result.meta.requestStatus).toBe('rejected');
    expect(getWalletConnectionApi).toHaveBeenCalledTimes(1);
    expect(wallet().options).toStrictEqual({ status: 'failed', list: [], platform: 'desktop' });
  });

  it('loads autoConnect from storage events for its key', async () => {
    await app.store.dispatch(initWallet());

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: AUTO_CONNECT_STORAGE_KEY,
        newValue: JSON.stringify({ mode: 'off' }),
      })
    );
    expect(wallet().autoConnect).toStrictEqual({ mode: 'off' });

    window.dispatchEvent(
      new StorageEvent('storage', { key: AUTO_CONNECT_STORAGE_KEY, newValue: null })
    );
    expect(wallet().autoConnect).toStrictEqual({ mode: 'environment' });

    window.dispatchEvent(
      new StorageEvent('storage', { key: 'other', newValue: JSON.stringify({ mode: 'off' }) })
    );
    expect(wallet().autoConnect).toStrictEqual({ mode: 'environment' });
  });
});

describe('off from another tab', () => {
  it('forgets a known address with nothing active', async () => {
    localStorage.setItem(
      AUTO_CONNECT_STORAGE_KEY,
      JSON.stringify({ mode: 'wallet', walletId: WALLETCONNECT })
    );
    await app.store.dispatch(initWallet());
    rehydrateAddress(BOB);
    expect(wallet().active).toBeNull();
    expect(wallet().address).toBe(BOB);

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: AUTO_CONNECT_STORAGE_KEY,
        newValue: JSON.stringify({ mode: 'off' }),
      })
    );

    expect(wallet().autoConnect).toStrictEqual({ mode: 'off' });
    expect(wallet().address).toBeUndefined();
  });
});

describe('tryToAutoReconnect', () => {
  it('reconnects once both init and rehydration are done, init last', async () => {
    rehydrate();
    await flush();
    expect(api.reconnect).not.toHaveBeenCalled();

    await app.store.dispatch(initWallet());
    await flush();
    expect(api.reconnect).toHaveBeenCalledTimes(1);

    rehydrate();
    app.store.dispatch(walletModalOpened());
    await flush();
    expect(api.reconnect).toHaveBeenCalledTimes(1);
  });

  it('reconnects once both init and rehydration are done, rehydration last', async () => {
    await app.store.dispatch(initWallet());
    await flush();
    expect(api.reconnect).not.toHaveBeenCalled();

    rehydrate();
    await flush();
    expect(api.reconnect).toHaveBeenCalledTimes(1);

    rehydrate();
    await flush();
    expect(api.reconnect).toHaveBeenCalledTimes(1);
    expect(app.dispatched(tryToAutoReconnect.pending)).toHaveLength(1);
  });
});

describe('askForWalletConnection', () => {
  it('opens the wallet list', async () => {
    await app.store.dispatch(askForWalletConnection());
    expect(wallet().modal).toStrictEqual({ step: 'list' });
  });
});

describe('walletConnectTo', () => {
  beforeEach(async () => {
    await app.store.dispatch(initWallet());
    app.store.dispatch(
      walletOptionsChanged({ status: 'ready', list: OPTIONS, platform: 'desktop' })
    );
    app.store.dispatch(walletModalOpened());
  });

  it('asks the API to connect with the request id and fulfils once it returns', async () => {
    const result = await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));

    expect(result.meta.requestStatus).toBe('fulfilled');
    expect(api.connect).toHaveBeenCalledExactlyOnceWith(WALLETCONNECT, result.meta.requestId);
    expect(wallet().modal).toStrictEqual({
      step: 'loading',
      requestId: result.meta.requestId,
      wallet: { id: WALLETCONNECT, name: `${WALLETCONNECT} name`, icon: `${WALLETCONNECT}.svg` },
    });
  });

  it.each(['loading', 'connecting'] as const)('refuses to run while %s', async stage => {
    const first = await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));
    app.store.dispatch(
      walletConnectProgress({ requestId: first.meta.requestId, stage: { stage } })
    );
    api.connect.mockClear();
    app.actions.length = 0;

    await app.store.dispatch(walletConnectTo({ walletId: METAMASK }));

    expect(api.connect).not.toHaveBeenCalled();
    expect(app.dispatched(walletConnectTo.pending)).toHaveLength(0);
    expect(wallet().modal).toMatchObject({ step: stage, requestId: first.meta.requestId });
  });

  it('runs again from the qr step', async () => {
    const first = await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));
    app.store.dispatch(
      walletConnectProgress({
        requestId: first.meta.requestId,
        stage: { stage: 'qr', uri: 'wc:abc' },
      })
    );
    api.connect.mockClear();

    await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));

    expect(api.connect).toHaveBeenCalledTimes(1);
  });

  it('shows load-failed when the API cannot be loaded', async () => {
    getWalletConnectionApi.mockRejectedValue(
      new TypeError('Failed to fetch dynamically imported module')
    );

    const result = await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));

    expect(result.meta.requestStatus).toBe('rejected');
    expect(result.payload).toBeUndefined();
    expect(walletConnectTo.rejected.match(result) && result.error.message).toBe(
      'Failed to fetch dynamically imported module'
    );
    expect(console.warn).not.toHaveBeenCalled();
    expect(wallet().modal).toMatchObject({
      step: 'error',
      requestId: result.meta.requestId,
      error: 'load-failed',
    });
  });

  it('shows unknown when the connect call throws', async () => {
    api.connect.mockImplementation(() => {
      throw new Error('boom');
    });

    const result = await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));

    expect(wallet().modal).toMatchObject({
      step: 'error',
      requestId: result.meta.requestId,
      error: 'unknown',
    });
  });
});

describe('walletModalClose and walletModalBack', () => {
  beforeEach(async () => {
    await app.store.dispatch(initWallet());
    app.store.dispatch(
      walletOptionsChanged({ status: 'ready', list: OPTIONS, platform: 'desktop' })
    );
    app.store.dispatch(walletModalOpened());
  });

  it.each([
    { thunk: walletModalClose, modal: { step: 'closed' } },
    { thunk: walletModalBack, modal: { step: 'list' } },
  ])('$thunk.typePrefix cancels the pending request first', async ({ thunk, modal }) => {
    const connect = await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));
    let stepWhenCancelled: string | undefined;
    api.cancel.mockImplementation(() => {
      stepWhenCancelled = wallet().modal.step;
    });

    await app.store.dispatch(thunk());

    expect(api.cancel).toHaveBeenCalledExactlyOnceWith(connect.meta.requestId);
    expect(stepWhenCancelled).toBe('loading');
    expect(wallet().modal).toStrictEqual(modal);
  });

  it.each([
    { thunk: walletModalClose, modal: { step: 'closed' } },
    { thunk: walletModalBack, modal: { step: 'list' } },
  ])('$thunk.typePrefix cancels nothing without a pending request', async ({ thunk, modal }) => {
    await app.store.dispatch(thunk());

    expect(api.cancel).not.toHaveBeenCalled();
    expect(wallet().modal).toStrictEqual(modal);
  });

  it.each([
    { thunk: walletModalClose, modal: { step: 'closed' } },
    { thunk: walletModalBack, modal: { step: 'list' } },
  ])(
    '$thunk.typePrefix rejects when the API cannot be loaded, and still updates the modal',
    async ({ thunk, modal }) => {
      await app.store.dispatch(walletConnectTo({ walletId: WALLETCONNECT }));
      getWalletConnectionApi.mockRejectedValue(new TypeError('chunk failed'));

      const result = await app.store.dispatch(thunk());

      expect(result.meta.requestStatus).toBe('rejected');
      expect(thunk.rejected.match(result) && result.error.message).toBe('chunk failed');
      expect(console.warn).not.toHaveBeenCalled();
      expect(wallet().modal).toStrictEqual(modal);
    }
  );
});

describe('askForNetworkChange', () => {
  beforeEach(async () => {
    await app.store.dispatch(initWallet());
    await connectedTo(METAMASK, ALICE);
  });

  it('asks the API to switch chain', async () => {
    await app.store.dispatch(askForNetworkChange({ chainId: 'bsc' }));
    expect(api.switchChain).toHaveBeenCalledExactlyOnceWith('bsc');
    expect(wallet().modal).toStrictEqual({ step: 'closed' });
  });

  it('opens switch-chain-error for the active wallet when the switch fails', async () => {
    api.switchChain.mockRejectedValue(
      new SwitchChainNotSupportedError({ connector: { name: 'MetaMask' } as never })
    );

    await app.store.dispatch(askForNetworkChange({ chainId: 'bsc' }));

    expect(wallet().modal).toStrictEqual({
      step: 'switch-chain-error',
      wallet: { id: METAMASK, name: `${METAMASK} name`, icon: `${METAMASK}.svg` },
      chainId: 'bsc',
      error: 'unsupported',
      detail: expect.any(String),
    });
  });

  it('rejects without a switch-chain error when the API cannot be loaded', async () => {
    getWalletConnectionApi.mockRejectedValue(new TypeError('chunk failed'));

    const result = await app.store.dispatch(askForNetworkChange({ chainId: 'bsc' }));

    expect(result.meta.requestStatus).toBe('rejected');
    expect(result.payload).toBeUndefined();
    expect(askForNetworkChange.rejected.match(result) && result.error.message).toBe('chunk failed');
    expect(wallet().modal).toStrictEqual({ step: 'closed' });
  });

  it('opens switch-chain-error when the user rejects the switch', async () => {
    api.switchChain.mockRejectedValue(new UserRejectedRequestError(new Error('User rejected')));

    await app.store.dispatch(askForNetworkChange({ chainId: 'bsc' }));

    expect(wallet().modal).toStrictEqual({
      step: 'switch-chain-error',
      wallet: { id: METAMASK, name: `${METAMASK} name`, icon: `${METAMASK}.svg` },
      chainId: 'bsc',
      error: 'unknown',
      detail: 'User rejected the request.',
    });
  });
});

describe('doDisconnectWallet', () => {
  beforeEach(async () => {
    await app.store.dispatch(initWallet());
  });

  it('disconnects the previously active wallet after clearing the state', async () => {
    await connectedTo(WALLETCONNECT, BOB);
    let activeWhenCalled: unknown = 'not called';
    api.disconnect.mockImplementation(async () => {
      activeWhenCalled = wallet().active;
    });

    await app.store.dispatch(doDisconnectWallet());

    expect(api.disconnect).toHaveBeenCalledExactlyOnceWith(WALLETCONNECT);
    expect(activeWhenCalled).toBeNull();
    expect(wallet().autoConnect).toStrictEqual({ mode: 'off' });
    expect(wallet().address).toBeUndefined();
  });

  it('forgets a known address without calling the API when nothing is active', async () => {
    await connectedTo(WALLETCONNECT, BOB);
    app.store.dispatch(walletConnectionsChanged([]));
    rehydrateAddress(BOB);
    expect(wallet().active).toBeNull();

    await app.store.dispatch(doDisconnectWallet());

    expect(api.disconnect).not.toHaveBeenCalled();
    expect(wallet().address).toBeUndefined();
    expect(wallet().autoConnect).toStrictEqual({ mode: 'off' });
  });
});

function rehydrateAddress(address: string) {
  app.store.dispatch({ type: REHYDRATE, key: 'wallet', payload: { address } });
}
