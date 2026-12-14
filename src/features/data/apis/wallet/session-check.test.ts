// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { Core, STORE_STORAGE_VERSION } from '@walletconnect/core';
import {
  SESSION_CONTEXT,
  SessionStore,
  SIGN_CLIENT_STORAGE_PREFIX,
} from '@walletconnect/sign-client';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Session = Parameters<InstanceType<typeof SessionStore>['set']>[1];

const WALLET_ID = 'wc:metamask';
const OTHER_WALLET_ID = 'wc:other';
const EVM_ACCOUNT = 'eip155:1:0x0000000000000000000000000000000000000001';
const SOLANA_ACCOUNT = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:11111111111111111111111111111111';
const HOUR_S = 60 * 60;
const NOW = 1_700_000_000_000;
const COINBASE_WALLET_SIGNER_TYPE_KEY = '-CBWSDK:SignerConfigurator:SignerType';
const BASE_ACCOUNT_STORE_KEY = 'base-acc-sdk.store';
const BASE_ACCOUNT_ADDRESS = '0x0000000000000000000000000000000000000001';

async function loadSessionCheck() {
  vi.resetModules();
  return import('./session-check.ts');
}

async function storeSessions(walletId: string, sessions: unknown, key = sessionKey(walletId)) {
  const { walletKeyValueStorage } = await import('./wagmi/storage.ts');
  await walletKeyValueStorage(walletId).setItem(key, sessions);
}

function sessionKey(walletId: string) {
  return `${SIGN_CLIENT_STORAGE_PREFIX}${STORE_STORAGE_VERSION}:${walletId}//${SESSION_CONTEXT}`;
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function namespace(accounts: string[]) {
  return { accounts, methods: ['eth_sendTransaction'], events: ['accountsChanged'] };
}

function walletSession({
  topic = 'topic',
  expiry = nowSeconds() + HOUR_S,
  namespaces = { eip155: namespace([EVM_ACCOUNT]) },
}: Partial<Pick<Session, 'topic' | 'expiry' | 'namespaces'>> = {}): Session {
  const metadata = { name: 'Test', description: 'Test', url: 'https://example.com', icons: [] };
  return {
    topic,
    pairingTopic: 'pairing',
    relay: { protocol: 'irn' },
    expiry,
    acknowledged: true,
    controller: 'controller',
    namespaces,
    requiredNamespaces: {},
    optionalNamespaces: {},
    self: { publicKey: 'self', metadata },
    peer: { publicKey: 'peer', metadata },
  };
}

function withoutNamespaces() {
  const { namespaces: _, ...session } = walletSession();
  return session;
}

function throwOnLocalStorage() {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('denied', 'SecurityError');
  });
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('hasWalletConnectSession', () => {
  it('is false when the wallet has no stored sessions', async () => {
    const { hasWalletConnectSession } = await loadSessionCheck();

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(false);
  });

  it('is false when every stored session has expired', async () => {
    const { hasWalletConnectSession } = await loadSessionCheck();
    await storeSessions(WALLET_ID, [
      walletSession({ topic: 'one', expiry: nowSeconds() - HOUR_S }),
      walletSession({ topic: 'two', expiry: nowSeconds() - 1 }),
    ]);

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(false);
  });

  it('counts a session expiring exactly now as expired', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const { hasWalletConnectSession } = await loadSessionCheck();

    await storeSessions(WALLET_ID, [walletSession({ expiry: NOW / 1000 })]);
    expect(await hasWalletConnectSession(WALLET_ID)).toBe(false);

    await storeSessions(WALLET_ID, [walletSession({ expiry: NOW / 1000 + 1 })]);
    expect(await hasWalletConnectSession(WALLET_ID)).toBe(true);
  });

  it.each<[boolean, string, Session['namespaces']]>([
    [true, 'accounts under eip155', { eip155: namespace([EVM_ACCOUNT]) }],
    [true, 'accounts under an inline eip155:1 key', { 'eip155:1': namespace([EVM_ACCOUNT]) }],
    [
      true,
      'eip155 accounts next to other namespaces',
      { solana: namespace([SOLANA_ACCOUNT]), eip155: namespace([EVM_ACCOUNT]) },
    ],
    [false, 'accounts only under solana', { solana: namespace([SOLANA_ACCOUNT]) }],
    [
      false,
      'an eip155 namespace without accounts',
      { eip155: namespace([]), solana: namespace([SOLANA_ACCOUNT]) },
    ],
    [
      false,
      'accounts under a key that extends eip155 without a colon',
      { eip1550: namespace([EVM_ACCOUNT]) },
    ],
    [false, 'no namespaces', {}],
  ])('is %s for a live session with %s', async (expected, _, namespaces) => {
    const { hasWalletConnectSession } = await loadSessionCheck();
    await storeSessions(WALLET_ID, [walletSession({ namespaces })]);

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(expected);
  });

  it('is true when any stored session is live with eip155 accounts', async () => {
    const { hasWalletConnectSession } = await loadSessionCheck();
    await storeSessions(WALLET_ID, [
      walletSession({ topic: 'expired', expiry: nowSeconds() - HOUR_S }),
      walletSession({ topic: 'solana', namespaces: { solana: namespace([SOLANA_ACCOUNT]) } }),
      walletSession({ topic: 'live' }),
    ]);

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(true);
  });

  it.each<[string, unknown]>([
    ['a stored value that is not an array', walletSession()],
    ['a stored string', 'session'],
    ['a null session', [null]],
    ['a session without namespaces', [withoutNamespaces()]],
    [
      'a session whose namespaces are not an object',
      [{ ...walletSession(), namespaces: 'eip155' }],
    ],
    [
      'an eip155 namespace that is not an object',
      [{ ...walletSession(), namespaces: { eip155: null } }],
    ],
    [
      'eip155 accounts that are not an array',
      [{ ...walletSession(), namespaces: { eip155: { accounts: EVM_ACCOUNT } } }],
    ],
    [
      'a session without a numeric expiry',
      [{ ...walletSession(), expiry: String(nowSeconds() + HOUR_S) }],
    ],
  ])('is false for %s', async (_, stored) => {
    const { hasWalletConnectSession } = await loadSessionCheck();
    await storeSessions(WALLET_ID, stored);

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(false);
  });

  it('finds a live session stored after malformed ones', async () => {
    const { hasWalletConnectSession } = await loadSessionCheck();
    await storeSessions(WALLET_ID, [null, 'session', withoutNamespaces(), walletSession()]);

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(true);
  });

  it("does not read another wallet's sessions", async () => {
    const { hasWalletConnectSession } = await loadSessionCheck();
    await storeSessions(OTHER_WALLET_ID, [walletSession()]);
    await storeSessions(OTHER_WALLET_ID, [walletSession()], sessionKey(WALLET_ID));

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(false);
    expect(await hasWalletConnectSession(OTHER_WALLET_ID)).toBe(true);
  });

  it('reads the sessions from IndexedDB, not from memory', async () => {
    await storeSessions(WALLET_ID, [walletSession()]);

    const { hasWalletConnectSession } = await loadSessionCheck();
    expect(await hasWalletConnectSession(WALLET_ID)).toBe(true);

    globalThis.indexedDB = new IDBFactory();
    const { hasWalletConnectSession: withEmptyIndexedDb } = await loadSessionCheck();
    expect(await withEmptyIndexedDb(WALLET_ID)).toBe(false);
  });

  it('rejects when the read fails', async () => {
    const error = new Error('read failed');
    const { hasWalletConnectSession } = await loadSessionCheck();
    const { KeyValueStorage } = await import('@walletconnect/keyvaluestorage');
    vi.spyOn(KeyValueStorage.prototype, 'getItem').mockRejectedValue(error);

    await expect(hasWalletConnectSession(WALLET_ID)).rejects.toBe(error);
  });

  it('rejects, rather than answering false, when the read does not finish within 3 s', async () => {
    const { hasWalletConnectSession } = await loadSessionCheck();
    await hasWalletConnectSession(WALLET_ID);
    const { KeyValueStorage } = await import('@walletconnect/keyvaluestorage');
    vi.spyOn(KeyValueStorage.prototype, 'getItem').mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const resolved = vi.fn();
    const rejected = vi.fn();

    hasWalletConnectSession(WALLET_ID).then(resolved, rejected);
    await vi.advanceTimersByTimeAsync(2999);
    expect(resolved).not.toHaveBeenCalled();
    expect(rejected).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(resolved).not.toHaveBeenCalled();
    expect(rejected).toHaveBeenCalledWith(expect.any(Error));
  });

  it('finds a live session saved by a WalletConnect session store for the wallet', async () => {
    vi.stubEnv('DISABLE_GLOBAL_CORE', 'true');
    const { hasWalletConnectSession } = await loadSessionCheck();
    const { walletKeyValueStorage } = await import('./wagmi/storage.ts');
    const core = new Core({
      customStoragePrefix: WALLET_ID,
      storage: walletKeyValueStorage(WALLET_ID),
      telemetryEnabled: false,
    });
    const sessions = new SessionStore(core, core.logger);
    await sessions.init();

    await sessions.set('topic', walletSession({ topic: 'topic' }));

    expect(await hasWalletConnectSession(WALLET_ID)).toBe(true);
    expect(await hasWalletConnectSession(OTHER_WALLET_ID)).toBe(false);
  });
});

describe('hasCoinbaseWalletSession', () => {
  it('is true when the Coinbase Wallet SDK has stored a signer type', async () => {
    localStorage.setItem(COINBASE_WALLET_SIGNER_TYPE_KEY, 'scw');
    const { hasCoinbaseWalletSession } = await loadSessionCheck();

    expect(await hasCoinbaseWalletSession()).toBe(true);
  });

  it('is false when no signer type is stored', async () => {
    const { hasCoinbaseWalletSession } = await loadSessionCheck();

    expect(await hasCoinbaseWalletSession()).toBe(false);
  });

  it('is false when the stored signer type is empty', async () => {
    localStorage.setItem(COINBASE_WALLET_SIGNER_TYPE_KEY, '');
    const { hasCoinbaseWalletSession } = await loadSessionCheck();

    expect(await hasCoinbaseWalletSession()).toBe(false);
  });

  it('is false, without throwing, when localStorage throws', async () => {
    localStorage.setItem(COINBASE_WALLET_SIGNER_TYPE_KEY, 'scw');
    const { hasCoinbaseWalletSession } = await loadSessionCheck();
    expect(await hasCoinbaseWalletSession()).toBe(true);

    throwOnLocalStorage();

    await expect(hasCoinbaseWalletSession()).resolves.toBe(false);
  });
});

describe('hasBaseAccountSession', () => {
  it('is true when the Base Account SDK store holds connected accounts', async () => {
    localStorage.setItem(
      BASE_ACCOUNT_STORE_KEY,
      JSON.stringify({ state: { account: { accounts: [BASE_ACCOUNT_ADDRESS] } }, version: 0 })
    );
    const { hasBaseAccountSession } = await loadSessionCheck();

    expect(await hasBaseAccountSession()).toBe(true);
  });

  it('is false when nothing is stored', async () => {
    const { hasBaseAccountSession } = await loadSessionCheck();

    expect(await hasBaseAccountSession()).toBe(false);
  });

  it.each<[string, string]>([
    ['invalid JSON', '{'],
    ['JSON null', 'null'],
    ['a store without state', JSON.stringify({ version: 0 })],
    ['a store without an account', JSON.stringify({ state: {} })],
    ['a store whose account has no accounts', JSON.stringify({ state: { account: {} } })],
    ['a store with no accounts', JSON.stringify({ state: { account: { accounts: [] } } })],
    [
      'a store whose accounts are not an array',
      JSON.stringify({ state: { account: { accounts: BASE_ACCOUNT_ADDRESS } } }),
    ],
  ])('is false for %s', async (_, stored) => {
    localStorage.setItem(BASE_ACCOUNT_STORE_KEY, stored);
    const { hasBaseAccountSession } = await loadSessionCheck();

    expect(await hasBaseAccountSession()).toBe(false);
  });

  it('is false, without throwing, when localStorage throws', async () => {
    localStorage.setItem(
      BASE_ACCOUNT_STORE_KEY,
      JSON.stringify({ state: { account: { accounts: [BASE_ACCOUNT_ADDRESS] } } })
    );
    const { hasBaseAccountSession } = await loadSessionCheck();
    expect(await hasBaseAccountSession()).toBe(true);

    throwOnLocalStorage();

    await expect(hasBaseAccountSession()).resolves.toBe(false);
  });
});
