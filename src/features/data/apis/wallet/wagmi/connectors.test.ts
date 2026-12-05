// @vitest-environment happy-dom

import type { Config, Connector, CreateConnectorFn } from '@wagmi/core';
import { createConfig, createConnector } from '@wagmi/core';
import type { Address } from 'viem';
import { http } from 'viem';
import { mainnet } from 'viem/chains';
import type { Mock, MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectorWallet } from './connectors.ts';
import {
  createWalletConnector,
  evictConnector,
  pendingReconnect,
  reconnectConnector,
  removeConnection,
  walletIdForUid,
} from './connectors.ts';
import type * as StorageModule from './storage.ts';

type ConnectResult = { accounts: readonly Address[]; chainId: number };

type FakeMethods = {
  getProvider: Mock<() => Promise<unknown>>;
  isAuthorized: Mock<() => Promise<boolean>>;
  connect: Mock<(parameters?: { isReconnecting?: boolean }) => Promise<ConnectResult>>;
};

const storage = vi.hoisted(() => ({
  clearKeyValue: vi.fn<(walletId: string) => Promise<void>>(),
}));

vi.mock('./storage.ts', async importOriginal => {
  const actual = await importOriginal<typeof StorageModule>();
  return { ...actual, clearWalletKeyValueStorage: storage.clearKeyValue };
});

const FIRST: Address = '0x1111111111111111111111111111111111111111';
const SECOND: Address = '0x2222222222222222222222222222222222222222';
const WALLET_ID = 'wc:fake';

let warn: MockInstance<typeof console.warn>;

function testConfig(): Config {
  return createConfig({
    chains: [mainnet],
    transports: { [mainnet.id]: http() },
    connectors: [],
    multiInjectedProviderDiscovery: false,
    storage: null,
  });
}

function fakeProvider() {
  return { request: vi.fn(), on: vi.fn(), removeListener: vi.fn() };
}

function fakeMethods(): FakeMethods {
  return {
    getProvider: vi.fn(async () => fakeProvider()),
    isAuthorized: vi.fn(async () => true),
    connect: vi.fn(async () => ({ accounts: [FIRST], chainId: mainnet.id })),
  };
}

function connectorProperties(methods: FakeMethods = fakeMethods()) {
  return {
    id: 'fake',
    name: 'Fake',
    type: 'fake',
    getProvider: methods.getProvider,
    isAuthorized: methods.isAuthorized,
    connect: methods.connect as ReturnType<CreateConnectorFn>['connect'],
    disconnect: async () => {},
    getAccounts: async () => [FIRST],
    getChainId: async () => mainnet.id,
    onAccountsChanged() {},
    onChainChanged() {},
    onDisconnect() {},
  };
}

function fakeConnectorFn(methods?: FakeMethods): CreateConnectorFn {
  return createConnector(() => connectorProperties(methods));
}

function fakeWallet(id = WALLET_ID, connectorFn: CreateConnectorFn = fakeConnectorFn()) {
  return {
    id,
    name: `Wallet ${id}`,
    loadConnector: vi.fn(async () => connectorFn),
  } satisfies ConnectorWallet;
}

function addConnector(config: Config, connectorFn: CreateConnectorFn = fakeConnectorFn()) {
  const connector = config._internal.connectors.setup(connectorFn);
  config._internal.connectors.setState(connectors => [...connectors, connector]);
  return connector;
}

function selfConnect(connector: Connector, accounts: readonly Address[] = [FIRST]) {
  connector.emitter.emit('connect', { accounts, chainId: mainnet.id });
}

function connectionUids(config: Config) {
  return [...config.state.connections.keys()];
}

function connectorUids(config: Config) {
  return config.connectors.map(({ uid }) => uid);
}

function localStorageKeys() {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).sort();
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function isSettled(promise: Promise<unknown>) {
  let settled = false;
  void promise.then(
    () => (settled = true),
    () => (settled = true)
  );
  await new Promise(resolve => setTimeout(resolve, 0));
  return settled;
}

beforeEach(() => {
  localStorage.clear();
  storage.clearKeyValue.mockReset().mockResolvedValue(undefined);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createWalletConnector', () => {
  it('shares one connector between concurrent and later calls, loading the wallet once', async () => {
    const config = testConfig();
    const wallet = fakeWallet();

    const [first, second] = await Promise.all([
      createWalletConnector(config, wallet),
      createWalletConnector(config, wallet),
    ]);
    const later = await createWalletConnector(config, wallet);

    expect(second).toBe(first);
    expect(later).toBe(first);
    expect(wallet.loadConnector).toHaveBeenCalledOnce();
    expect(connectorUids(config)).toEqual([first.uid]);
  });

  it('loads the wallet again on the next call after a creation fails', async () => {
    const config = testConfig();
    const wallet = fakeWallet();
    wallet.loadConnector.mockRejectedValueOnce(new Error('load failed'));

    await expect(createWalletConnector(config, wallet)).rejects.toThrow('load failed');
    const connector = await createWalletConnector(config, wallet);

    expect(wallet.loadConnector).toHaveBeenCalledTimes(2);
    expect(connectorUids(config)).toEqual([connector.uid]);
  });

  it('keeps a separate connector per config', async () => {
    const first = testConfig();
    const second = testConfig();
    const wallet = fakeWallet();

    const a = await createWalletConnector(first, wallet);
    const b = await createWalletConnector(second, wallet);

    expect(b).not.toBe(a);
    expect(wallet.loadConnector).toHaveBeenCalledTimes(2);
    expect(connectorUids(first)).toEqual([a.uid]);
    expect(connectorUids(second)).toEqual([b.uid]);
  });

  it('gives the connector the wallet id and name before wagmi copies it', async () => {
    const config = testConfig();
    const inner = createConnector(() => ({
      ...connectorProperties(),
      id: 'walletConnect',
      name: 'WalletConnect',
      get requestedChainsStorageKey() {
        return `${this.id}.requestedChains`;
      },
    }));

    const connector = await createWalletConnector(config, {
      id: WALLET_ID,
      name: 'Fake Wallet',
      loadConnector: async () => inner,
    });

    expect(connector.id).toBe(WALLET_ID);
    expect(connector.name).toBe('Fake Wallet');
    expect(connector.requestedChainsStorageKey).toBe(`${WALLET_ID}.requestedChains`);
  });

  it('gives the wallet id and name to a connector whose id and name are getters', async () => {
    const config = testConfig();
    const inner = createConnector(() => ({
      ...connectorProperties(),
      get id() {
        return 'injected';
      },
      get name() {
        return 'Injected';
      },
    }));

    const connector = await createWalletConnector(config, {
      id: 'eip6963:io.fake',
      name: 'Fake Wallet',
      loadConnector: async () => inner,
    });

    expect(connector.id).toBe('eip6963:io.fake');
    expect(connector.name).toBe('Fake Wallet');
  });

  it('adds the connector to the config and maps its uid to the wallet id', async () => {
    const config = testConfig();

    const connector = await createWalletConnector(config, fakeWallet());

    expect(config.connectors).toHaveLength(1);
    expect(config.connectors[0]).toBe(connector);
    expect(walletIdForUid(connector.uid)).toBe(WALLET_ID);
    expect(walletIdForUid('unknown-uid')).toBeUndefined();
  });

  it('maps the uid to the wallet id before the connector store announces the connector', async () => {
    const config = testConfig();
    const announced: (string | undefined)[] = [];
    config._internal.connectors.subscribe(connectors => {
      announced.push(...connectors.map(({ uid }) => walletIdForUid(uid)));
    });

    await createWalletConnector(config, fakeWallet());

    expect(announced).toEqual([WALLET_ID]);
  });

  it('gives the connector storage under wagmi.<walletId>. keys', async () => {
    const config = testConfig();
    const captured: { storage?: Parameters<CreateConnectorFn>[0]['storage'] } = {};
    const inner = createConnector(params => {
      captured.storage = params.storage;
      return connectorProperties();
    });

    await createWalletConnector(config, {
      id: WALLET_ID,
      name: 'Fake Wallet',
      loadConnector: async () => inner,
    });
    await captured.storage?.setItem(`${WALLET_ID}.requestedChains`, [1]);

    expect(localStorageKeys()).toEqual([`wagmi.${WALLET_ID}.${WALLET_ID}.requestedChains`]);
  });
});

describe('evictConnector', () => {
  it('removes the connector from the config and from the cache', async () => {
    const config = testConfig();
    const wallet = fakeWallet();
    const first = await createWalletConnector(config, wallet);

    await evictConnector(config, WALLET_ID, { clearStorage: false });

    expect(config.connectors).toEqual([]);
    const second = await createWalletConnector(config, wallet);
    expect(second).not.toBe(first);
    expect(wallet.loadConnector).toHaveBeenCalledTimes(2);
    expect(connectorUids(config)).toEqual([second.uid]);
  });

  it("removes the connector's connection and keeps the others", async () => {
    const config = testConfig();
    const other = addConnector(config);
    const connector = await createWalletConnector(config, fakeWallet());
    selfConnect(other, [SECOND]);
    selfConnect(connector);

    await evictConnector(config, WALLET_ID, { clearStorage: false });

    expect(connectionUids(config)).toEqual([other.uid]);
    expect(config.state.current).toBe(other.uid);
  });

  it("clears the wallet's wagmi keys and key-value storage when asked", async () => {
    localStorage.setItem(`wagmi.${WALLET_ID}.${WALLET_ID}.requestedChains`, '[1]');
    localStorage.setItem('wagmi.wc:other.wc:other.requestedChains', '[1]');
    const config = testConfig();
    await createWalletConnector(config, fakeWallet());

    await evictConnector(config, WALLET_ID, { clearStorage: true });

    expect(localStorageKeys()).toEqual(['wagmi.wc:other.wc:other.requestedChains']);
    expect(storage.clearKeyValue).toHaveBeenCalledExactlyOnceWith(WALLET_ID);
    expect(config.connectors).toEqual([]);
  });

  it("keeps the wallet's storage when not asked to clear it", async () => {
    localStorage.setItem(`wagmi.${WALLET_ID}.${WALLET_ID}.requestedChains`, '[1]');
    const config = testConfig();
    await createWalletConnector(config, fakeWallet());

    await evictConnector(config, WALLET_ID, { clearStorage: false });

    expect(localStorageKeys()).toEqual([`wagmi.${WALLET_ID}.${WALLET_ID}.requestedChains`]);
    expect(storage.clearKeyValue).not.toHaveBeenCalled();
    expect(config.connectors).toEqual([]);
  });

  it('waits for a creation in flight, then removes its connector', async () => {
    const config = testConfig();
    const wallet = fakeWallet();
    const load = deferred<CreateConnectorFn>();
    wallet.loadConnector.mockReturnValueOnce(load.promise);
    const creation = createWalletConnector(config, wallet);

    const eviction = evictConnector(config, WALLET_ID, { clearStorage: false });

    expect(await isSettled(eviction)).toBe(false);
    load.resolve(fakeConnectorFn());
    await eviction;
    const connector = await creation;
    expect(connector.id).toBe(WALLET_ID);
    expect(config.connectors).toEqual([]);
  });

  it('logs one warning naming the wallet', async () => {
    const config = testConfig();
    await createWalletConnector(config, fakeWallet());

    await evictConnector(config, WALLET_ID, { clearStorage: false });

    expect(warn.mock.calls).toEqual([['[wallet] connector-evicted', { walletId: WALLET_ID }]]);
  });

  it('never throws, even when the creation in flight and clearing storage reject', async () => {
    const config = testConfig();
    const wallet = fakeWallet();
    wallet.loadConnector.mockRejectedValueOnce(new Error('load failed'));
    const creation = createWalletConnector(config, wallet);
    const clearError = new Error('clear failed');
    storage.clearKeyValue.mockRejectedValueOnce(clearError);

    await expect(
      evictConnector(config, WALLET_ID, { clearStorage: true })
    ).resolves.toBeUndefined();

    await expect(creation).rejects.toThrow('load failed');
    expect(warn).toHaveBeenCalledWith('[wallet] storage-clear-failed', {
      walletId: WALLET_ID,
      error: clearError,
    });
    expect(warn).toHaveBeenCalledWith('[wallet] connector-evicted', { walletId: WALLET_ID });
  });

  it('only clears storage for a wallet without a connector', async () => {
    localStorage.setItem(`wagmi.${WALLET_ID}.${WALLET_ID}.requestedChains`, '[1]');
    const config = testConfig();
    const other = addConnector(config);
    selfConnect(other);

    await evictConnector(config, WALLET_ID, { clearStorage: true });

    expect(connectorUids(config)).toEqual([other.uid]);
    expect(connectionUids(config)).toEqual([other.uid]);
    expect(localStorageKeys()).toEqual([]);
    expect(storage.clearKeyValue).toHaveBeenCalledExactlyOnceWith(WALLET_ID);
  });
});

describe('removeConnection', () => {
  it('removes only that connection, keeping current and the status', () => {
    const config = testConfig();
    const a = addConnector(config);
    const b = addConnector(config);
    selfConnect(a);
    selfConnect(b, [SECOND]);

    removeConnection(config, a.uid);

    expect(connectionUids(config)).toEqual([b.uid]);
    expect(config.state.current).toBe(b.uid);
    expect(config.state.status).toBe('connected');
  });

  it('moves current to the first remaining connection', () => {
    const config = testConfig();
    const [a, b, c] = [addConnector(config), addConnector(config), addConnector(config)];
    selfConnect(a);
    selfConnect(b);
    selfConnect(c);
    config.setState(state => ({ ...state, current: b.uid }));

    removeConnection(config, b.uid);

    expect(connectionUids(config)).toEqual([a.uid, c.uid]);
    expect(config.state.current).toBe(a.uid);
  });

  it('sets current to null and the status to disconnected when the last connection goes', () => {
    const config = testConfig();
    const a = addConnector(config);
    selfConnect(a);

    removeConnection(config, a.uid);

    expect(config.state.connections.size).toBe(0);
    expect(config.state.current).toBeNull();
    expect(config.state.status).toBe('disconnected');
  });

  it('leaves a status other than connected alone when the last connection goes', () => {
    const config = testConfig();
    const a = addConnector(config);
    selfConnect(a);
    config.setState(state => ({ ...state, status: 'connecting' }));

    removeConnection(config, a.uid);

    expect(config.state.connections.size).toBe(0);
    expect(config.state.current).toBeNull();
    expect(config.state.status).toBe('connecting');
  });

  it('lets the wallet connect itself again', () => {
    const config = testConfig();
    const a = addConnector(config);
    selfConnect(a);
    expect(a.emitter.listenerCount('connect')).toBe(0);

    removeConnection(config, a.uid);

    expect(a.emitter.listenerCount('change')).toBe(0);
    expect(a.emitter.listenerCount('disconnect')).toBe(0);
    selfConnect(a, [SECOND]);
    expect(config.state.connections.get(a.uid)?.accounts).toEqual([SECOND]);
  });

  it('lets a connector without a connection connect itself again', () => {
    const config = testConfig();
    const a = addConnector(config);
    a.emitter.off('connect', config._internal.events.connect);

    removeConnection(config, a.uid);

    selfConnect(a);
    expect(connectionUids(config)).toEqual([a.uid]);
  });
});

describe('reconnectConnector', () => {
  function setup() {
    const config = testConfig();
    const methods = fakeMethods();
    const connector = addConnector(config, fakeConnectorFn(methods));
    return { config, methods, connector };
  }

  it('records the connection and keeps the others', async () => {
    const { config, methods, connector } = setup();
    const other = addConnector(config);
    selfConnect(other, [SECOND]);

    const result = await reconnectConnector(config, connector, 1000);

    expect(result).toBe('connected');
    expect(methods.connect).toHaveBeenCalledWith({ isReconnecting: true });
    expect(connectionUids(config)).toEqual([other.uid, connector.uid]);
    const connection = config.state.connections.get(connector.uid);
    expect(connection?.accounts).toEqual([FIRST]);
    expect(connection?.chainId).toBe(mainnet.id);
    expect(connection?.connector).toBe(connector);
    expect(config.state.connections.get(other.uid)?.accounts).toEqual([SECOND]);
    expect(config.state.current).toBe(other.uid);
  });

  it('makes the connection current when there is none', async () => {
    const { config, connector } = setup();

    await reconnectConnector(config, connector, 1000);

    expect(config.state.current).toBe(connector.uid);
    expect(config.state.status).toBe('connected');
  });

  it('never sets the status to connecting or reconnecting', async () => {
    const { config, connector } = setup();
    const statuses: string[] = [];
    config.subscribe(
      state => state.status,
      status => statuses.push(status)
    );

    const result = await reconnectConnector(config, connector, 1000);

    expect(result).toBe('connected');
    expect(statuses).toEqual(['connected']);
  });

  it('returns connected at once for a connector that already has a connection', async () => {
    const { config, methods, connector } = setup();
    selfConnect(connector);

    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('connected');

    expect(methods.getProvider).not.toHaveBeenCalled();
  });

  it('gives a second call the promise of the call in flight', async () => {
    const { config, methods, connector } = setup();
    const provider = deferred<unknown>();
    methods.getProvider.mockReturnValueOnce(provider.promise);

    const first = reconnectConnector(config, connector, 1000);
    const second = reconnectConnector(config, connector, 1000);

    expect(second).toBe(first);
    provider.resolve(fakeProvider());
    await expect(first).resolves.toBe('connected');
    expect(methods.getProvider).toHaveBeenCalledOnce();
    expect(methods.connect).toHaveBeenCalledOnce();
  });

  it('starts again once the previous attempt has finished', async () => {
    const { config, methods, connector } = setup();
    methods.isAuthorized.mockResolvedValueOnce(false);

    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('none');
    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('connected');

    expect(methods.getProvider).toHaveBeenCalledTimes(2);
  });

  it('gives none without connecting when the wallet is not authorised', async () => {
    const { config, methods, connector } = setup();
    methods.isAuthorized.mockResolvedValueOnce(false);

    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('none');

    expect(methods.isAuthorized).toHaveBeenCalledOnce();
    expect(methods.connect).not.toHaveBeenCalled();
    expect(config.state.connections.size).toBe(0);
  });

  it('gives none for an empty account list', async () => {
    const { config, methods, connector } = setup();
    methods.connect.mockResolvedValueOnce({ accounts: [], chainId: mainnet.id });

    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('none');

    expect(methods.connect).toHaveBeenCalledOnce();
    expect(config.state.connections.size).toBe(0);
    expect(config.state.status).toBe('disconnected');
  });

  it('gives none without asking for authorisation when there is no provider', async () => {
    const { config, methods, connector } = setup();
    methods.getProvider.mockResolvedValueOnce(undefined);

    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('none');

    expect(methods.getProvider).toHaveBeenCalledOnce();
    expect(methods.isAuthorized).not.toHaveBeenCalled();
    expect(config.state.connections.size).toBe(0);
  });

  it.each([
    ['getProvider', (methods: FakeMethods) => methods.getProvider],
    ['isAuthorized', (methods: FakeMethods) => methods.isAuthorized],
    ['connect', (methods: FakeMethods) => methods.connect],
  ] as const)('gives error when %s rejects', async (method, pick) => {
    const { config, methods, connector } = setup();
    const error = new Error(`${method} failed`);
    pick(methods).mockRejectedValueOnce(error);

    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('error');

    expect(pick(methods)).toHaveBeenCalledOnce();
    expect(config.state.connections.size).toBe(0);
    expect(warn).toHaveBeenCalledExactlyOnceWith('[wallet] reconnect-failed', {
      walletId: undefined,
      error,
    });
  });

  it('logs one warning naming the wallet for an error', async () => {
    const config = testConfig();
    const methods = fakeMethods();
    const connector = await createWalletConnector(
      config,
      fakeWallet(WALLET_ID, fakeConnectorFn(methods))
    );
    const error = new Error('getProvider failed');
    methods.getProvider.mockRejectedValueOnce(error);

    await expect(reconnectConnector(config, connector, 1000)).resolves.toBe('error');

    expect(warn.mock.calls).toEqual([
      ['[wallet] reconnect-failed', { walletId: WALLET_ID, error }],
    ]);
  });

  it('gives timeout when the timeout passes first, and still applies a later success', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { config, methods, connector } = setup();
    const connect = deferred<ConnectResult>();
    methods.connect.mockReturnValueOnce(connect.promise);
    const settled = vi.fn();

    void reconnectConnector(config, connector, 10_000).then(settled);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledExactlyOnceWith('timeout');
    expect(config.state.connections.size).toBe(0);
    connect.resolve({ accounts: [FIRST], chainId: mainnet.id });
    await vi.waitFor(() => expect(connectionUids(config)).toEqual([connector.uid]));
    expect(config.state.status).toBe('connected');
    expect(config.state.current).toBe(connector.uid);
  });

  it('lets the wallet change and end the connection, but not connect itself again', async () => {
    const { config, connector } = setup();

    await reconnectConnector(config, connector, 1000);

    expect(connector.emitter.listenerCount('connect')).toBe(0);
    connector.emitter.emit('change', { accounts: [SECOND], chainId: 10 });
    const connection = config.state.connections.get(connector.uid);
    expect(connection?.accounts).toEqual([SECOND]);
    expect(connection?.chainId).toBe(10);
    connector.emitter.emit('disconnect');
    expect(config.state.connections.size).toBe(0);
  });
});

describe('pendingReconnect', () => {
  function setup() {
    const config = testConfig();
    const methods = fakeMethods();
    const connector = addConnector(config, fakeConnectorFn(methods));
    return { config, methods, connector };
  }

  it('returns the reconnect call in flight for the connector, and nothing once it settles', async () => {
    const { config, methods, connector } = setup();
    const other = addConnector(config);
    const provider = deferred<unknown>();
    methods.getProvider.mockReturnValueOnce(provider.promise);

    const call = reconnectConnector(config, connector, 1000);

    expect(pendingReconnect(connector)).toBe(call);
    expect(pendingReconnect(other)).toBeUndefined();
    provider.resolve(fakeProvider());
    await call;
    expect(pendingReconnect(connector)).toBeUndefined();
  });

  it('returns nothing for a connector that was never reconnected', () => {
    const { connector } = setup();

    expect(pendingReconnect(connector)).toBeUndefined();
  });

  it('returns nothing for a connector that already has a connection', () => {
    const { config, connector } = setup();
    selfConnect(connector);

    void reconnectConnector(config, connector, 1000);

    expect(pendingReconnect(connector)).toBeUndefined();
  });

  it('returns nothing once the call has timed out, while the attempt is still running', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { config, methods, connector } = setup();
    const connect = deferred<ConnectResult>();
    methods.connect.mockReturnValueOnce(connect.promise);

    const call = reconnectConnector(config, connector, 1000);
    await vi.advanceTimersByTimeAsync(1000);

    await expect(call).resolves.toBe('timeout');
    expect(pendingReconnect(connector)).toBeUndefined();
  });
});
