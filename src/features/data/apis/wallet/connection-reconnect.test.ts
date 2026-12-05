// @vitest-environment happy-dom

import type * as WagmiCore from '@wagmi/core';
import type { CreateConnectorFn } from '@wagmi/core';
import { createConnector, connect as wagmiConnect } from '@wagmi/core';
import type { Address, EIP1193Provider } from 'viem';
import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChainEntity } from '../../entities/chain.ts';
import { WalletConnectionApi } from './connection.ts';
import type {
  AutoConnect,
  ReconnectStatus,
  WalletConnectionOptions,
  WalletConnectionSummary,
} from './connection-types.ts';
import { readPendingConnect, writePendingConnect } from './pending-connect.ts';
import type { PlatformBehaviour, WalletDefinition } from './registry-types.ts';
import type * as StorageModule from './wagmi/storage.ts';
import { walletKeyValueStorage } from './wagmi/storage.ts';

type ConnectResult = { accounts: readonly Address[]; chainId: number };
type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};
type RequestHandler = (params: unknown) => unknown;
type FakeWallet = ReturnType<typeof createFakeWallet>;

const fixtures = vi.hoisted(() => ({ definitions: [] as WalletDefinition[] }));

vi.mock('./definitions/index.ts', () => ({ WALLET_DEFINITIONS: fixtures.definitions }));

vi.mock('@wagmi/core', async importOriginal => {
  const actual = await importOriginal<typeof WagmiCore>();
  return { ...actual, connect: vi.fn(actual.connect) };
});

vi.mock('./wagmi/storage.ts', async importOriginal => {
  const actual = await importOriginal<typeof StorageModule>();
  return { ...actual, walletKeyValueStorage: vi.fn(actual.walletKeyValueStorage) };
});

const ADDRESS: Address = '0x1111111111111111111111111111111111111111';
const SECOND: Address = '0x2222222222222222222222222222222222222222';
const BASE_ID = 8453;
const FOUND_ID = 'eip6963:com.found';
const OTHER_ID = 'eip6963:com.other';
const COLLAPSED_RDNS = 'com.collapsed';
const COLLAPSED_FOUND_ID = `eip6963:${COLLAPSED_RDNS}`;
const MISSING_ID = 'eip6963:com.missing';
const LINKED_APP_LINK = 'linked://';
const DEEP_LINK_KEY = 'WALLETCONNECT_DEEPLINK_CHOICE';
const UUID = '350670db-19fa-4704-a166-e52e178b59d2';
const OTHER_UUID = '4f1e1c4a-7d2b-4c1e-9a6b-2f3d4e5f6a7b';
const NEW_UUID = '9b2c7e3a-5f1d-4a8b-b6c4-1d2e3f4a5b6c';
const NEWER_UUID = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';
const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const PENDING: ReconnectStatus = { status: 'pending' };
const IDLE: ReconnectStatus = { status: 'idle' };
const STATIC_IDS = ['wc:linked', 'popup', 'plain', 'collapsed'];

const POPUP: Record<'desktop' | 'mobile', PlatformBehaviour> = {
  desktop: { connect: 'popup' },
  mobile: { connect: 'popup' },
};

const fakes = new Map<string, FakeWallet>();

fixtures.definitions.push(
  definition('wc:linked', 'Linked Wallet', {
    desktop: { connect: 'qr' },
    mobile: { connect: 'app-link', appLink: LINKED_APP_LINK },
  }),
  definition('popup', 'Popup Wallet', POPUP),
  { ...definition('plain', 'Plain Wallet', POPUP), hasStoredSession: undefined },
  { ...definition('collapsed', 'Collapsed Wallet', POPUP), rdns: COLLAPSED_RDNS }
);

let warn: MockInstance<typeof console.warn>;
let addListener: MockInstance<typeof window.addEventListener>;

function definition(
  id: string,
  name: string,
  platforms: Record<'desktop' | 'mobile', PlatformBehaviour>
): WalletDefinition {
  return {
    id,
    name,
    icon: `${id}.svg`,
    loadConnector: () => fake(id).load(),
    hasStoredSession: () => fake(id).hasStoredSession(),
    platforms,
  };
}

function fake(walletId: string): FakeWallet {
  let wallet = fakes.get(walletId);
  if (!wallet) {
    wallet = createFakeWallet();
    fakes.set(walletId, wallet);
  }
  return wallet;
}

function createFakeWallet() {
  const wallet = {
    hasStoredSession: vi.fn<() => Promise<boolean>>(async () => true),
    load: vi.fn<() => Promise<CreateConnectorFn>>(),
    getProvider: vi.fn<() => Promise<unknown>>(async () => ({})),
    isAuthorized: vi.fn<() => Promise<boolean>>(async () => true),
    connect: vi.fn<(parameters?: { isReconnecting?: boolean }) => Promise<ConnectResult>>(
      async () => ({ accounts: [ADDRESS], chainId: BASE_ID })
    ),
  };
  wallet.load.mockImplementation(async () => fakeConnectorFn(wallet));
  return wallet;
}

function fakeConnectorFn(wallet: FakeWallet): CreateConnectorFn {
  return createConnector(() => ({
    id: 'fake',
    name: 'Fake',
    type: 'fake',
    connect: wallet.connect as unknown as ReturnType<CreateConnectorFn>['connect'],
    disconnect: async () => {},
    getAccounts: async () => [ADDRESS],
    getChainId: async () => BASE_ID,
    getProvider: () => wallet.getProvider(),
    isAuthorized: () => wallet.isAuthorized(),
    onAccountsChanged() {},
    onChainChanged() {},
    onDisconnect() {},
  }));
}

function fakeEip1193(overrides: Record<string, RequestHandler> = {}) {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const handlers: Record<string, RequestHandler> = {
    eth_chainId: () => '0x2105',
    eth_accounts: () => [ADDRESS],
    eth_requestAccounts: () => [ADDRESS],
    wallet_requestPermissions: () => [{ caveats: [{ value: [ADDRESS] }] }],
    ...overrides,
  };
  const request = vi.fn(async ({ method, params }: { method: string; params?: unknown }) =>
    handlers[method]?.(params)
  );
  const provider = {
    request,
    on(event: string, listener: (...args: unknown[]) => void) {
      listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
    },
    removeListener(event: string, listener: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(listener);
    },
  };
  return {
    provider: provider as unknown as EIP1193Provider,
    request,
    methods: () => request.mock.calls.map(([{ method }]) => method),
    emit(event: string, ...args: unknown[]) {
      for (const listener of listeners.get(event) ?? []) {
        listener(...args);
      }
    },
  };
}

function announce(rdns: string, name: string, eip1193 = fakeEip1193(), uuid = UUID) {
  const detail = { info: { uuid, name, icon: ICON, rdns }, provider: eip1193.provider };
  const answer = () =>
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  window.addEventListener('eip6963:requestProvider', answer);
  answer();
  return eip1193;
}

function chain(id: ChainEntity['id'], networkChainId: number): ChainEntity {
  const viemFields: Pick<
    ChainEntity,
    'id' | 'name' | 'networkChainId' | 'rpc' | 'explorerUrl' | 'multicall3Address' | 'native'
  > = {
    id,
    name: `Chain ${id}`,
    networkChainId,
    rpc: [`https://rpc.${id}.example`],
    explorerUrl: `https://explorer.${id}.example`,
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
    native: { symbol: 'ETH', oracleId: 'ETH', decimals: 18 },
  };
  return viemFields as ChainEntity;
}

const CHAINS = [chain('base', BASE_ID)];

async function setup(autoConnect: AutoConnect = { mode: 'environment' }) {
  const options = {
    chains: CHAINS,
    getActiveWalletId: vi.fn<() => string | undefined>(() => undefined),
    getAutoConnect: vi.fn<WalletConnectionOptions['getAutoConnect']>(() => autoConnect),
    onConnectionsChanged: vi.fn<WalletConnectionOptions['onConnectionsChanged']>(),
    onOptionsChanged: vi.fn<WalletConnectionOptions['onOptionsChanged']>(),
    onConnectProgress: vi.fn<WalletConnectionOptions['onConnectProgress']>(),
    onReconnectStatus: vi.fn<WalletConnectionOptions['onReconnectStatus']>(),
    onReconnectFallback: vi.fn<WalletConnectionOptions['onReconnectFallback']>(),
    onPendingConnectRestored: vi.fn<WalletConnectionOptions['onPendingConnectRestored']>(),
  } satisfies WalletConnectionOptions;
  const api = new WalletConnectionApi(options);
  await settle();
  return {
    api,
    options,
    statuses: () => options.onReconnectStatus.mock.calls.map(([status]) => status),
    summaries: () => options.onConnectionsChanged.mock.lastCall?.[0] ?? [],
  };
}

function summary(
  walletId: string,
  overrides: Partial<WalletConnectionSummary> = {}
): WalletConnectionSummary {
  return {
    walletId,
    accounts: [ADDRESS],
    networkChainId: BASE_ID,
    chainId: 'base',
    providedByEnvironment: walletId.startsWith('eip6963:'),
    ...overrides,
  };
}

function pendingFor(walletId: string): ReconnectStatus {
  return { status: 'pending', walletId };
}

function recordingStorage() {
  return {
    getKeys: async () => [],
    getEntries: async () => [],
    getItem: async () => undefined,
    setItem: vi.fn<(key: string, value: unknown) => Promise<void>>(async () => {}),
    removeItem: async () => {},
  };
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function settle() {
  return new Promise<void>(resolve => setImmediate(resolve));
}

function onMobile() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
}

function expectUntouched(walletId: string) {
  expect(fake(walletId).hasStoredSession).not.toHaveBeenCalled();
  expect(fake(walletId).load).not.toHaveBeenCalled();
}

beforeEach(() => {
  fakes.clear();
  localStorage.clear();
  vi.mocked(wagmiConnect).mockClear();
  vi.mocked(walletKeyValueStorage).mockClear();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  addListener = vi.spyOn(window, 'addEventListener');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
  for (const [type, listener] of addListener.mock.calls) {
    if (listener) {
      window.removeEventListener(type, listener);
    }
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('reconnect in off mode', () => {
  it('reconnects nothing and loads no wallet', async () => {
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'off' });

    await t.api.reconnect();

    expect(found.methods()).not.toContain('eth_accounts');
    STATIC_IDS.forEach(expectUntouched);
    expect(t.summaries()).toEqual([]);
    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
  });
});

describe('reconnect to a saved found wallet', () => {
  it('reconnects it when it is present, recording its connection', async () => {
    announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: FOUND_ID });

    await t.api.reconnect();

    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps it saved when it is locked, and records it when it connects itself', async () => {
    let accounts: Address[] = [];
    const found = announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ eth_accounts: () => accounts })
    );
    const other = announce('com.other', 'Other Wallet', fakeEip1193(), OTHER_UUID);
    const t = await setup({ mode: 'wallet', walletId: FOUND_ID });

    await t.api.reconnect();

    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(other.methods()).not.toContain('eth_accounts');
    expect(t.summaries()).toEqual([]);
    expect(warn.mock.calls).toEqual([['[wallet] reconnect-none', { walletId: FOUND_ID }]]);

    accounts = [ADDRESS];
    found.emit('accountsChanged', [ADDRESS]);
    await settle();

    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
  });

  it('reconnects it when it is listed within 3 s', async () => {
    const t = await setup({ mode: 'wallet', walletId: FOUND_ID });
    const done = t.api.reconnect();
    await vi.advanceTimersByTimeAsync(2_999);

    announce('com.found', 'Found Wallet');
    await done;

    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps it saved when it is listed within 3 s but locked, logging one warning', async () => {
    const t = await setup({ mode: 'wallet', walletId: FOUND_ID });
    const done = t.api.reconnect();
    await vi.advanceTimersByTimeAsync(1_000);

    announce('com.found', 'Found Wallet', fakeEip1193({ eth_accounts: () => [] }));
    await done;

    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(t.summaries()).toEqual([]);
    expect(warn.mock.calls).toEqual([['[wallet] reconnect-none', { walletId: FOUND_ID }]]);
  });

  it('falls back when it is not listed within 3 s, then reconnects the environment', async () => {
    const from: AutoConnect = { mode: 'wallet', walletId: MISSING_ID };
    announce('com.found', 'Found Wallet');
    const t = await setup(from);

    const done = t.api.reconnect();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(t.summaries()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(t.options.onReconnectFallback.mock.calls).toEqual([[from]]);
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(warn.mock.calls).toEqual([
      ['[wallet] reconnect-fallback', { from, reason: 'not-found' }],
    ]);
  });
});

describe('reconnect to a saved wallet that is not listed', () => {
  it('falls back for an unknown wallet, then reconnects the environment', async () => {
    const from: AutoConnect = { mode: 'wallet', walletId: 'unknown' };
    announce('com.found', 'Found Wallet');
    const t = await setup(from);

    await t.api.reconnect();

    expect(t.options.onReconnectFallback.mock.calls).toEqual([[from]]);
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(warn.mock.calls).toEqual([
      ['[wallet] reconnect-fallback', { from, reason: 'unknown-wallet' }],
    ]);
  });

  it('falls back for a definition hidden by a found wallet with the same rdns, without loading it', async () => {
    const from: AutoConnect = { mode: 'wallet', walletId: 'collapsed' };
    announce(COLLAPSED_RDNS, 'Collapsed Extension');
    const t = await setup(from);

    await t.api.reconnect();

    expect(t.options.onReconnectFallback.mock.calls).toEqual([[from]]);
    expectUntouched('collapsed');
    expect(t.summaries()).toEqual([summary(COLLAPSED_FOUND_ID)]);
    expect(warn.mock.calls).toEqual([['[wallet] reconnect-fallback', { from, reason: 'hidden' }]]);
  });
});

describe('reconnect to a saved wallet with a stored-session check', () => {
  it('checks the session, then loads and reconnects the wallet', async () => {
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    await t.api.reconnect();

    const wallet = fake('popup');
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup'), IDLE]);
    expect(wallet.hasStoredSession).toHaveBeenCalledOnce();
    expect(wallet.load).toHaveBeenCalledOnce();
    const [checked] = wallet.hasStoredSession.mock.invocationCallOrder;
    const [reported] = t.options.onReconnectStatus.mock.invocationCallOrder.slice(1);
    const [loaded] = wallet.load.mock.invocationCallOrder;
    expect(checked).toBeLessThan(reported);
    expect(reported).toBeLessThan(loaded);
    expect(wallet.connect.mock.calls).toEqual([[{ isReconnecting: true }]]);
    expect(t.summaries()).toEqual([summary('popup')]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('falls back without loading the wallet when there is no stored session', async () => {
    const from: AutoConnect = { mode: 'wallet', walletId: 'popup' };
    fake('popup').hasStoredSession.mockResolvedValue(false);
    announce('com.found', 'Found Wallet');
    const t = await setup(from);

    await t.api.reconnect();

    expect(t.options.onReconnectFallback.mock.calls).toEqual([[from]]);
    expect(fake('popup').load).not.toHaveBeenCalled();
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(warn.mock.calls).toEqual([
      ['[wallet] reconnect-fallback', { from, reason: 'no-session' }],
    ]);
  });

  it('stops without falling back when the session check rejects', async () => {
    const error = new Error('storage blocked');
    fake('popup').hasStoredSession.mockRejectedValue(error);
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    await t.api.reconnect();

    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(fake('popup').load).not.toHaveBeenCalled();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(warn.mock.calls).toEqual([
      ['[wallet] session-check-failed', { walletId: 'popup', error }],
    ]);
  });

  it('stops without falling back when the session check takes 3 s', async () => {
    fake('popup').hasStoredSession.mockReturnValue(new Promise(() => {}));
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    const done = t.api.reconnect();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(t.statuses()).toEqual([PENDING]);
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(fake('popup').load).not.toHaveBeenCalled();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(warn.mock.calls).toEqual([['[wallet] session-check-timeout', { walletId: 'popup' }]]);
  });
});

describe('reconnect to a saved wallet without a stored-session check', () => {
  it('loads and reconnects the wallet', async () => {
    const t = await setup({ mode: 'wallet', walletId: 'plain' });

    await t.api.reconnect();

    expect(fake('plain').connect.mock.calls).toEqual([[{ isReconnecting: true }]]);
    expect(t.summaries()).toEqual([summary('plain')]);
    expect(t.statuses()).toEqual([PENDING, pendingFor('plain'), IDLE]);
  });
});

describe('reconnect results for a saved wallet', () => {
  it('falls back when the wallet has no connection, then reconnects the environment', async () => {
    const from: AutoConnect = { mode: 'wallet', walletId: 'popup' };
    fake('popup').isAuthorized.mockResolvedValue(false);
    announce('com.found', 'Found Wallet');
    const t = await setup(from);

    await t.api.reconnect();

    expect(t.options.onReconnectFallback.mock.calls).toEqual([[from]]);
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup'), IDLE]);
    expect(warn.mock.calls).toEqual([
      ['[wallet] reconnect-none', { walletId: 'popup' }],
      ['[wallet] reconnect-fallback', { from, reason: 'no-connection' }],
    ]);
  });

  it('stops without falling back when the reconnect takes 10 s, and records a later success', async () => {
    const connect = deferred<ConnectResult>();
    fake('popup').connect.mockReturnValue(connect.promise);
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    const done = t.api.reconnect();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup')]);
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(t.statuses()).toEqual([PENDING, pendingFor('popup'), IDLE]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(warn.mock.calls).toEqual([['[wallet] reconnect-timeout', { walletId: 'popup' }]]);

    connect.resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await settle();

    expect(t.summaries()).toEqual([summary('popup')]);
  });

  it('stops without falling back when the reconnect fails', async () => {
    const error = new Error('provider failed');
    fake('popup').getProvider.mockRejectedValue(error);
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    await t.api.reconnect();

    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup'), IDLE]);
    expect(warn.mock.calls).toEqual([['[wallet] reconnect-failed', { walletId: 'popup', error }]]);
  });

  it('stops without falling back when the wallet fails to load', async () => {
    const error = new Error('chunk failed');
    fake('popup').load.mockRejectedValue(error);
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    await t.api.reconnect();

    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup'), IDLE]);
    expect(warn.mock.calls).toEqual([
      ['[wallet] reconnect-load-failed', { walletId: 'popup', error }],
    ]);
  });
});

describe('a user choice during the reconnect', () => {
  it('a connect stops the reconnect, and a later missing session does not fall back', async () => {
    const session = deferred<boolean>();
    fake('popup').hasStoredSession.mockReturnValue(session.promise);
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });
    const done = t.api.reconnect();
    await settle();

    t.api.connect('plain', 'r1');
    await done;
    expect(t.statuses()).toEqual([PENDING, IDLE]);
    session.resolve(false);
    await settle();

    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(fake('popup').load).not.toHaveBeenCalled();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(warn).not.toHaveBeenCalled();
  });

  it('a disconnect stops the reconnect, and a later missing connection does not fall back', async () => {
    const authorized = deferred<boolean>();
    fake('popup').isAuthorized.mockReturnValue(authorized.promise);
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });
    const done = t.api.reconnect();
    await settle();
    expect(fake('popup').isAuthorized).toHaveBeenCalledOnce();

    await t.api.disconnect('popup');
    await done;
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup'), IDLE]);
    authorized.resolve(false);
    await settle();

    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(warn.mock.calls).toEqual([['[wallet] reconnect-none', { walletId: 'popup' }]]);
  });

  it('a connect while waiting for a saved found wallet stops the reconnect without falling back', async () => {
    const t = await setup({ mode: 'wallet', walletId: MISSING_ID });
    const done = t.api.reconnect();
    await vi.advanceTimersByTimeAsync(1_000);

    t.api.connect('plain', 'r1');
    await done;
    await vi.advanceTimersByTimeAsync(2_000);

    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('reconnect in environment mode', () => {
  it('reconnects only listed found wallets', async () => {
    announce('com.found', 'Found Wallet');
    const t = await setup();

    await t.api.reconnect();

    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    STATIC_IDS.forEach(expectUntouched);
    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('reconnects every authorised found wallet in parallel, going idle once all have settled', async () => {
    const first = deferred<Address[]>();
    const second = deferred<Address[]>();
    const found = announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ eth_accounts: () => first.promise })
    );
    const other = announce(
      'com.other',
      'Other Wallet',
      fakeEip1193({ eth_accounts: () => second.promise }),
      OTHER_UUID
    );
    const t = await setup();

    const done = t.api.reconnect();
    await settle();
    expect(found.methods()).toContain('eth_accounts');
    expect(other.methods()).toContain('eth_accounts');

    first.resolve([ADDRESS]);
    await settle();
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.statuses()).toEqual([PENDING]);

    second.resolve([SECOND]);
    await done;

    expect(t.summaries()).toEqual([summary(FOUND_ID), summary(OTHER_ID, { accounts: [SECOND] })]);
    expect(t.statuses()).toEqual([PENDING, IDLE]);
  });
});

describe('a pending WalletConnect connect', () => {
  it('is restored first and reported, writes the deep link on mobile, and is removed', async () => {
    onMobile();
    const storage = recordingStorage();
    vi.mocked(walletKeyValueStorage).mockReturnValueOnce(storage);
    writePendingConnect('wc:linked');
    announce('com.found', 'Found Wallet');
    const t = await setup();

    await t.api.reconnect();

    expect(t.options.onPendingConnectRestored.mock.calls).toEqual([['wc:linked']]);
    expect(t.summaries()).toEqual([summary('wc:linked'), summary(FOUND_ID)]);
    expect(fake('wc:linked').connect.mock.calls).toEqual([[{ isReconnecting: true }]]);
    expect(readPendingConnect()).toBeUndefined();
    expect(walletKeyValueStorage).toHaveBeenCalledExactlyOnceWith('wc:linked');
    expect(storage.setItem).toHaveBeenCalledExactlyOnceWith(DEEP_LINK_KEY, {
      href: LINKED_APP_LINK,
      name: 'Linked Wallet',
    });
  });

  it('is restored without a deep link on desktop', async () => {
    writePendingConnect('wc:linked');
    const t = await setup({ mode: 'off' });

    await t.api.reconnect();

    expect(t.options.onPendingConnectRestored.mock.calls).toEqual([['wc:linked']]);
    expect(t.summaries()).toEqual([summary('wc:linked')]);
    expect(walletKeyValueStorage).not.toHaveBeenCalled();
    expect(readPendingConnect()).toBeUndefined();
  });

  it('is removed without loading the wallet when it has no stored session', async () => {
    fake('wc:linked').hasStoredSession.mockResolvedValue(false);
    writePendingConnect('wc:linked');
    announce('com.found', 'Found Wallet');
    const t = await setup();

    await t.api.reconnect();

    expect(fake('wc:linked').hasStoredSession).toHaveBeenCalledOnce();
    expect(fake('wc:linked').load).not.toHaveBeenCalled();
    expect(t.options.onPendingConnectRestored).not.toHaveBeenCalled();
    expect(readPendingConnect()).toBeUndefined();
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
  });

  it('is removed without being reported when the wallet has no connection', async () => {
    fake('wc:linked').isAuthorized.mockResolvedValue(false);
    writePendingConnect('wc:linked');
    announce('com.found', 'Found Wallet');
    const t = await setup();

    await t.api.reconnect();

    expect(t.options.onPendingConnectRestored).not.toHaveBeenCalled();
    expect(readPendingConnect()).toBeUndefined();
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([['[wallet] reconnect-none', { walletId: 'wc:linked' }]]);
  });

  it('is not reported when a user connect comes first, though its connection is recorded', async () => {
    onMobile();
    const connect = deferred<ConnectResult>();
    fake('wc:linked').connect.mockReturnValueOnce(connect.promise);
    writePendingConnect('wc:linked');
    const t = await setup({ mode: 'off' });
    const done = t.api.reconnect();
    await settle();
    expect(fake('wc:linked').connect).toHaveBeenCalledOnce();

    t.api.connect('plain', 'r1');
    await done;
    connect.resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await settle();

    expect(t.options.onPendingConnectRestored).not.toHaveBeenCalled();
    expect(walletKeyValueStorage).not.toHaveBeenCalled();
    expect(t.summaries()).toContainEqual(summary('wc:linked'));
  });

  it('is restored before the saved wallet is reconnected', async () => {
    writePendingConnect('wc:linked');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    await t.api.reconnect();

    expect(t.summaries()).toEqual([summary('wc:linked'), summary('popup')]);
    expect(fake('wc:linked').connect.mock.invocationCallOrder[0]).toBeLessThan(
      fake('popup').hasStoredSession.mock.invocationCallOrder[0]
    );
  });
});

describe('found wallet connectors added once the reconnect has started', () => {
  it.each<{ name: string; autoConnect: AutoConnect }>([
    { name: 'environment mode', autoConnect: { mode: 'environment' } },
    { name: 'wallet mode for it', autoConnect: { mode: 'wallet', walletId: FOUND_ID } },
  ])('are reconnected when eligible under $name and nothing is active', async ({ autoConnect }) => {
    const t = await setup({ mode: 'off' });
    await t.api.reconnect();
    t.options.getAutoConnect.mockReturnValue(autoConnect);

    announce('com.found', 'Found Wallet');
    await settle();

    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
  });

  it('are reconnected when listed during the first reconnect, after the environment step has started', async () => {
    const accounts = deferred<Address[]>();
    const found = announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ eth_accounts: () => accounts.promise })
    );
    const t = await setup();
    const done = t.api.reconnect();
    await settle();
    expect(found.methods()).toContain('eth_accounts');

    announce('com.other', 'Other Wallet', fakeEip1193(), OTHER_UUID);
    await settle();
    expect(t.summaries()).toEqual([summary(OTHER_ID)]);
    expect(t.statuses()).toEqual([PENDING]);

    accounts.resolve([ADDRESS]);
    await done;

    expect(t.summaries()).toEqual([summary(OTHER_ID), summary(FOUND_ID)]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("are reconnected when a found wallet's provider changes", async () => {
    announce('com.found', 'Found Wallet');
    const t = await setup();
    await t.api.reconnect();
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);

    const replacement = announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ eth_accounts: () => [SECOND] }),
      NEW_UUID
    );
    await settle();

    expect(replacement.methods()).toContain('eth_accounts');
    expect(t.summaries()).toEqual([summary(FOUND_ID, { accounts: [SECOND] })]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
  });

  it('are not reconnected before the reconnect is first called', async () => {
    const session = deferred<boolean>();
    fake('wc:linked').hasStoredSession.mockReturnValue(session.promise);
    writePendingConnect('wc:linked');
    const t = await setup();
    const found = announce('com.found', 'Found Wallet');
    await settle();
    const replacement = announce('com.found', 'Found Wallet', fakeEip1193(), NEW_UUID);
    await settle();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(replacement.methods()).not.toContain('eth_accounts');

    const done = t.api.reconnect();
    const during = announce('com.other', 'Other Wallet', fakeEip1193(), OTHER_UUID);
    await settle();
    expect(during.methods()).toContain('eth_accounts');
    expect(replacement.methods()).not.toContain('eth_accounts');

    session.resolve(false);
    await done;

    expect(found.methods()).not.toContain('eth_accounts');
    expect(t.summaries()).toEqual([summary(OTHER_ID), summary(FOUND_ID)]);
  });

  it('are not reconnected while a wallet is active', async () => {
    const t = await setup({ mode: 'off' });
    await t.api.reconnect();
    t.options.getAutoConnect.mockReturnValue({ mode: 'environment' });
    t.options.getActiveWalletId.mockReturnValue('popup');

    const found = announce('com.found', 'Found Wallet');
    await settle();
    const replacement = announce('com.found', 'Found Wallet', fakeEip1193(), NEW_UUID);
    await settle();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(replacement.methods()).not.toContain('eth_accounts');

    t.options.getActiveWalletId.mockReturnValue(undefined);
    const latest = announce('com.found', 'Found Wallet', fakeEip1193(), NEWER_UUID);
    await settle();

    expect(replacement.methods()).not.toContain('eth_accounts');
    expect(latest.methods()).toContain('eth_accounts');
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
  });

  it.each<{ name: string; autoConnect: AutoConnect }>([
    { name: 'off mode', autoConnect: { mode: 'off' } },
    { name: 'wallet mode for another wallet', autoConnect: { mode: 'wallet', walletId: 'popup' } },
  ])('are not reconnected when not eligible under $name', async ({ autoConnect }) => {
    const t = await setup({ mode: 'off' });
    await t.api.reconnect();
    t.options.getAutoConnect.mockReturnValue(autoConnect);

    const found = announce('com.found', 'Found Wallet');
    await settle();
    const replacement = announce('com.found', 'Found Wallet', fakeEip1193(), NEW_UUID);
    await settle();
    expect(found.methods()).not.toContain('eth_accounts');
    expect(replacement.methods()).not.toContain('eth_accounts');
    expect(t.summaries()).toEqual([]);

    t.options.getAutoConnect.mockReturnValue({ mode: 'wallet', walletId: FOUND_ID });
    const latest = announce('com.found', 'Found Wallet', fakeEip1193(), NEWER_UUID);
    await settle();

    expect(latest.methods()).toContain('eth_accounts');
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
  });

  it.each<{ name: string; autoConnect: AutoConnect }>([
    { name: 'environment mode', autoConnect: { mode: 'environment' } },
    { name: 'wallet mode for it', autoConnect: { mode: 'wallet', walletId: 'popup' } },
  ])('never include a static wallet connector, under $name', async ({ autoConnect }) => {
    const t = await setup({ mode: 'off' });
    await t.api.reconnect();
    t.options.getAutoConnect.mockReturnValue(autoConnect);

    t.api.connect('popup', 'r1');
    await settle();

    expect(fake('popup').load).toHaveBeenCalledOnce();
    expect(fake('popup').isAuthorized).not.toHaveBeenCalled();
  });

  it('get 10 s to reconnect, logging one warning when they do not', async () => {
    const t = await setup({ mode: 'off' });
    await t.api.reconnect();
    t.options.getAutoConnect.mockReturnValue({ mode: 'environment' });

    announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ eth_accounts: () => new Promise(() => {}) })
    );
    await vi.advanceTimersByTimeAsync(9_999);
    expect(warn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(warn.mock.calls).toEqual([['[wallet] reconnect-timeout', { walletId: FOUND_ID }]]);
    expect(t.options.onReconnectFallback).not.toHaveBeenCalled();
  });
});

describe('reconnect status', () => {
  it('returns to idle when a step throws, logging one warning', async () => {
    const error = new Error('dispatch failed');
    const from: AutoConnect = { mode: 'wallet', walletId: 'unknown' };
    const t = await setup(from);
    t.options.onReconnectFallback.mockImplementation(() => {
      throw error;
    });

    await expect(t.api.reconnect()).resolves.toBeUndefined();

    expect(t.statuses()).toEqual([PENDING, IDLE]);
    expect(warn.mock.calls).toEqual([
      ['[wallet] reconnect-fallback', { from, reason: 'unknown-wallet' }],
      ['[wallet] reconnect-error', { error }],
    ]);
  });

  it('skips the remaining steps after 20 s and returns to idle', async () => {
    const load = deferred<CreateConnectorFn>();
    fake('popup').load.mockReturnValueOnce(load.promise);
    const t = await setup({ mode: 'wallet', walletId: 'popup' });

    const done = t.api.reconnect();
    await vi.advanceTimersByTimeAsync(19_999);
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup')]);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(t.statuses()).toEqual([PENDING, pendingFor('popup'), IDLE]);

    load.resolve(fakeConnectorFn(fake('popup')));
    await settle();

    expect(fake('popup').getProvider).not.toHaveBeenCalled();
    expect(t.summaries()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('connect calls during the reconnect', () => {
  it('never happen, and no connect progress is reported', async () => {
    writePendingConnect('wc:linked');
    fake('popup').isAuthorized.mockResolvedValue(false);
    const found = announce('com.found', 'Found Wallet');
    const t = await setup({ mode: 'wallet', walletId: 'popup' });
    await t.api.reconnect();
    t.options.getAutoConnect.mockReturnValue({ mode: 'environment' });
    const other = announce('com.other', 'Other Wallet', fakeEip1193(), OTHER_UUID);
    await settle();

    expect(t.summaries()).toEqual([summary('wc:linked'), summary(FOUND_ID), summary(OTHER_ID)]);
    expect(wagmiConnect).not.toHaveBeenCalled();
    expect(t.options.onConnectProgress).not.toHaveBeenCalled();
    expect(fake('wc:linked').connect.mock.calls).toEqual([[{ isReconnecting: true }]]);
    expect(fake('popup').connect).not.toHaveBeenCalled();
    for (const methods of [found.methods(), other.methods()]) {
      expect(methods).not.toContain('wallet_requestPermissions');
      expect(methods).not.toContain('eth_requestAccounts');
    }
  });
});
