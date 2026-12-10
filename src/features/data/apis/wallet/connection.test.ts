// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import type { Config, Connector, CreateConnectorFn } from '@wagmi/core';
import { ConnectorNotConnectedError, createConnector } from '@wagmi/core';
import type { Address, EIP1193Provider } from 'viem';
import { BaseError, UserRejectedRequestError } from 'viem';
import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChainEntity } from '../../entities/chain.ts';
import { formatAppLink } from './app-links.ts';
import { WalletConnectionApi } from './connection.ts';
import type {
  ConnectStage,
  WalletConnectionOptions,
  WalletConnectionSummary,
} from './connection-types.ts';
import { readPendingConnect } from './pending-connect.ts';
import type * as RegistryModule from './registry.ts';
import { createRegistry } from './registry.ts';
import type { PlatformBehaviour, WalletDefinition, WalletOption } from './registry-types.ts';
import type * as ConfigModule from './wagmi/config.ts';
import { createWagmiConfig } from './wagmi/config.ts';
import { reconnectConnector } from './wagmi/connectors.ts';
import type * as StorageModule from './wagmi/storage.ts';
import { walletKeyValueStorage } from './wagmi/storage.ts';

type ConnectResult = { accounts: readonly Address[]; chainId: number };
type ConnectorEmitter = Connector['emitter'];
type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};
type RequestHandler = (params: unknown) => unknown;
type FakeWallet = ReturnType<typeof createFakeWallet>;
type Setup = ReturnType<typeof setup>;

const fixtures = vi.hoisted(() => ({ definitions: [] as WalletDefinition[] }));

vi.mock('./definitions/index.ts', () => ({ WALLET_DEFINITIONS: fixtures.definitions }));

vi.mock('./registry.ts', async importOriginal => {
  const actual = await importOriginal<typeof RegistryModule>();
  return { ...actual, createRegistry: vi.fn(actual.createRegistry) };
});

vi.mock('./wagmi/config.ts', async importOriginal => {
  const actual = await importOriginal<typeof ConfigModule>();
  return { ...actual, createWagmiConfig: vi.fn(actual.createWagmiConfig) };
});

vi.mock('./wagmi/storage.ts', async importOriginal => {
  const actual = await importOriginal<typeof StorageModule>();
  return { ...actual, walletKeyValueStorage: vi.fn(actual.walletKeyValueStorage) };
});

const ADDRESS: Address = '0x1111111111111111111111111111111111111111';
const SECOND: Address = '0x2222222222222222222222222222222222222222';
const BASE_ID = 8453;
const ARBITRUM_ID = 42161;
const FOUND_ID = 'eip6963:com.found';
const LINKED_WEB_LINK = 'https://linked.example/app';
const LINKED_APP_LINK = 'linked://';
const DEEP_LINK_KEY = 'WALLETCONNECT_DEEPLINK_CHOICE';
const UUID = '350670db-19fa-4704-a166-e52e178b59d2';
const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const LOADING: ConnectStage = { stage: 'loading' };
const CONNECTING: ConnectStage = { stage: 'connecting' };
const SUCCESS: ConnectStage = { stage: 'success' };
const REJECTED: ConnectStage = { stage: 'rejected' };

const URI_WALLETS = new Set(['wc:linked', 'wc:generic']);

const STATIC_OPTIONS: WalletOption[] = [
  {
    id: 'wc:linked',
    name: 'Linked Wallet',
    icon: 'wc:linked.svg',
    connect: 'qr',
    installed: false,
    install: [],
    providedByEnvironment: false,
    webApp: true,
  },
  {
    id: 'wc:generic',
    name: 'Generic Connect',
    icon: 'wc:generic.svg',
    connect: 'qr',
    installed: false,
    install: [],
    providedByEnvironment: false,
  },
  {
    id: 'popup',
    name: 'Popup Wallet',
    icon: 'popup.svg',
    connect: 'popup',
    installed: false,
    install: [],
    providedByEnvironment: false,
  },
];

const FOUND_OPTION: WalletOption = {
  id: FOUND_ID,
  name: 'Found Wallet',
  icon: ICON,
  connect: 'external',
  installed: true,
  install: [],
  providedByEnvironment: true,
};

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message);
  }
}

const fakes = new Map<string, FakeWallet>();

fixtures.definitions.push(
  definition('wc:linked', 'Linked Wallet', {
    desktop: { connect: 'qr', webLink: LINKED_WEB_LINK },
    mobile: { connect: 'app-link', appLink: LINKED_APP_LINK },
  }),
  definition('wc:generic', 'Generic Connect', {
    desktop: { connect: 'qr' },
    mobile: { connect: 'app-link' },
  }),
  definition('popup', 'Popup Wallet', {
    desktop: { connect: 'popup' },
    mobile: { connect: 'popup' },
  })
);

let warn: MockInstance<typeof console.warn>;
let addListener: MockInstance<typeof window.addEventListener>;

function definition(
  id: string,
  name: string,
  platforms: Record<'desktop' | 'mobile', PlatformBehaviour>
): WalletDefinition {
  return { id, name, icon: `${id}.svg`, loadConnector: () => fake(id).load(), platforms };
}

function fake(walletId: string): FakeWallet {
  let wallet = fakes.get(walletId);
  if (!wallet) {
    wallet = createFakeWallet(URI_WALLETS.has(walletId));
    fakes.set(walletId, wallet);
  }
  return wallet;
}

function uriFor(n: number) {
  return `wc:topic${n}@2?relay-protocol=irn&symKey=key${n}`;
}

function createFakeWallet(showsUri: boolean) {
  const wallet = {
    emitters: [] as ConnectorEmitter[],
    connects: [] as Deferred<ConnectResult>[],
    provider: {
      request: vi.fn(async ({ method }: { method: string }) =>
        method === 'eth_chainId' ? '0x2105' : null
      ),
    },
    load: vi.fn<() => Promise<CreateConnectorFn>>(),
    getProvider: vi.fn<() => Promise<unknown>>(),
    connect: vi.fn((emitter: ConnectorEmitter): Promise<ConnectResult> => {
      const call = deferred<ConnectResult>();
      wallet.connects.push(call);
      if (showsUri) {
        emitter.emit('message', { type: 'display_uri', data: uriFor(wallet.connects.length) });
      }
      return call.promise;
    }),
    disconnect: vi.fn<() => Promise<void>>(async () => {}),
    switchChain: vi.fn<(chainId: number) => void>(),
  };
  wallet.load.mockImplementation(async () => fakeConnectorFn(wallet));
  wallet.getProvider.mockImplementation(async () => wallet.provider);
  return wallet;
}

function fakeConnectorFn(wallet: FakeWallet): CreateConnectorFn {
  return createConnector(config => {
    wallet.emitters.push(config.emitter);
    return {
      id: 'fake',
      name: 'Fake',
      type: 'fake',
      connect: (() =>
        wallet.connect(config.emitter)) as unknown as ReturnType<CreateConnectorFn>['connect'],
      disconnect: () => wallet.disconnect(),
      getAccounts: async () => [ADDRESS],
      getChainId: async () => BASE_ID,
      getProvider: () => wallet.getProvider(),
      isAuthorized: async () => false,
      async switchChain({ chainId }) {
        wallet.switchChain(chainId);
        config.emitter.emit('change', { chainId });
        return config.chains.find(chain => chain.id === chainId) ?? config.chains[0];
      },
      onAccountsChanged() {},
      onChainChanged() {},
      onDisconnect() {},
    };
  });
}

function fakeEip1193(overrides: Record<string, RequestHandler> = {}) {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const handlers: Record<string, RequestHandler> = {
    eth_chainId: () => '0x2105',
    eth_accounts: () => [ADDRESS],
    eth_requestAccounts: () => [ADDRESS],
    wallet_requestPermissions: () => [{ caveats: [{ value: [ADDRESS] }] }],
    wallet_revokePermissions: () => null,
    ...overrides,
  };
  const request = vi.fn(async ({ method, params }: { method: string; params?: unknown }) =>
    handlers[method]?.(params)
  );
  const removeListener = vi.fn((event: string, listener: (...args: unknown[]) => void) => {
    listeners.get(event)?.delete(listener);
  });
  const provider = {
    request,
    on(event: string, listener: (...args: unknown[]) => void) {
      listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
    },
    removeListener,
  };
  return {
    provider: provider as unknown as EIP1193Provider,
    request,
    removeListener,
    methods: () => request.mock.calls.map(([{ method }]) => method),
    emit(event: string, ...args: unknown[]) {
      for (const listener of listeners.get(event) ?? []) {
        listener(...args);
      }
    },
  };
}

function announce(rdns: string, name: string, eip1193 = fakeEip1193()) {
  const detail = { info: { uuid: UUID, name, icon: ICON, rdns }, provider: eip1193.provider };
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

const CHAINS = [chain('base', BASE_ID), chain('arbitrum', ARBITRUM_ID)];

function setup() {
  const options = {
    chains: CHAINS,
    getActiveWalletId: vi.fn<() => string | undefined>(() => undefined),
    getAutoConnect: vi.fn<WalletConnectionOptions['getAutoConnect']>(() => ({
      mode: 'environment',
    })),
    onConnectionsChanged: vi.fn<WalletConnectionOptions['onConnectionsChanged']>(),
    onOptionsChanged: vi.fn<WalletConnectionOptions['onOptionsChanged']>(),
    onConnectProgress: vi.fn<WalletConnectionOptions['onConnectProgress']>(),
    onReconnectStatus: vi.fn<WalletConnectionOptions['onReconnectStatus']>(),
    onReconnectFallback: vi.fn<WalletConnectionOptions['onReconnectFallback']>(),
    onPendingConnectRestored: vi.fn<WalletConnectionOptions['onPendingConnectRestored']>(),
  } satisfies WalletConnectionOptions;
  const api = new WalletConnectionApi(options);
  const config = vi.mocked(createWagmiConfig).mock.results.at(-1)?.value as Config;
  return {
    api,
    options,
    config,
    stages: (requestId: string) =>
      options.onConnectProgress.mock.calls
        .filter(([id]) => id === requestId)
        .map(([, stage]) => stage),
    allSummaries: () => options.onConnectionsChanged.mock.calls.map(([list]) => list),
    summaries: () => options.onConnectionsChanged.mock.lastCall?.[0] ?? [],
    connector: (walletId: string) => config.connectors.find(({ id }) => id === walletId),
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
    providedByEnvironment: walletId === FOUND_ID,
    ...overrides,
  };
}

function qrStage(uri: string, webLink?: string): ConnectStage {
  return webLink === undefined ? { stage: 'qr', uri } : { stage: 'qr', uri, webLink };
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

function useFakeTimers() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
}

function onMobile() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
}

async function connectCall(wallet: FakeWallet, n: number) {
  await vi.waitFor(() => expect(wallet.connects.length).toBeGreaterThanOrEqual(n));
  return wallet.connects[n - 1];
}

async function connected(t: Setup, walletId: string, requestId = `connect ${walletId}`) {
  const wallet = fake(walletId);
  const calls = wallet.connects.length;
  t.api.connect(walletId, requestId);
  (await connectCall(wallet, calls + 1)).resolve({ accounts: [ADDRESS], chainId: BASE_ID });
  await vi.waitFor(() => expect(t.stages(requestId).at(-1)).toEqual(SUCCESS));
}

beforeEach(() => {
  fakes.clear();
  localStorage.clear();
  vi.mocked(createRegistry).mockClear();
  vi.mocked(createWagmiConfig).mockClear();
  vi.mocked(walletKeyValueStorage).mockClear();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  addListener = vi.spyOn(window, 'addEventListener');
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

describe('construction', () => {
  it("reports the registry's options as ready, and again when they change", () => {
    const t = setup();

    expect(t.options.onOptionsChanged.mock.calls).toEqual([['ready', STATIC_OPTIONS, 'desktop']]);

    announce('com.found', 'Found Wallet');

    expect(t.options.onOptionsChanged.mock.calls).toEqual([
      ['ready', STATIC_OPTIONS, 'desktop'],
      ['ready', [FOUND_OPTION, ...STATIC_OPTIONS], 'desktop'],
    ]);
  });

  it('reports the options for a mobile platform', () => {
    onMobile();

    const t = setup();

    expect(t.options.onOptionsChanged.mock.calls.map(([, , platform]) => platform)).toEqual([
      'mobile',
    ]);
  });

  it('reports failed options when building the registry throws, logging one warning', () => {
    const error = new Error('bad definitions');
    vi.mocked(createRegistry).mockImplementationOnce(() => {
      throw error;
    });

    const t = setup();

    expect(t.options.onOptionsChanged.mock.calls).toEqual([['failed', [], 'desktop']]);
    expect(warn.mock.calls).toEqual([['[wallet] registry-failed', { error }]]);
  });

  it('removes the shared WalletConnect deep link from localStorage', () => {
    localStorage.setItem(DEEP_LINK_KEY, JSON.stringify({ href: 'other://', name: 'Other' }));

    setup();

    expect(localStorage.getItem(DEEP_LINK_KEY)).toBeNull();
  });
});

describe('connection summaries', () => {
  it('follow a connect, then account, chain and disconnect events from the wallet', async () => {
    const t = setup();
    await connected(t, 'popup');
    const emitter = fake('popup').emitters[0];

    emitter.emit('change', { accounts: [SECOND] });
    emitter.emit('change', { chainId: ARBITRUM_ID });
    emitter.emit('change', { chainId: 1 });
    emitter.emit('disconnect');

    expect(t.allSummaries()).toEqual([
      [summary('popup')],
      [summary('popup', { accounts: [SECOND] })],
      [
        summary('popup', {
          accounts: [SECOND],
          networkChainId: ARBITRUM_ID,
          chainId: 'arbitrum',
        }),
      ],
      [summary('popup', { accounts: [SECOND], networkChainId: 1, chainId: null })],
      [],
    ]);
  });

  it('include a found wallet that connects itself once the registry lists it', async () => {
    const found = announce('com.found', 'Found Wallet');
    const t = setup();
    await vi.waitFor(() => expect(t.connector(FOUND_ID)).toBeDefined());

    found.emit('accountsChanged', [ADDRESS]);

    await vi.waitFor(() => expect(t.summaries()).toEqual([summary(FOUND_ID)]));
  });

  it('list every connection, in connection order', async () => {
    const t = setup();

    await connected(t, 'popup');
    await connected(t, 'wc:generic');

    expect(t.summaries()).toEqual([summary('popup'), summary('wc:generic')]);
  });
});

describe('connect', () => {
  it('emits loading, connecting, then success', async () => {
    const t = setup();

    t.api.connect('popup', 'r1');
    (await connectCall(fake('popup'), 1)).resolve({ accounts: [ADDRESS], chainId: BASE_ID });

    await vi.waitFor(() => expect(t.stages('r1')).toEqual([LOADING, CONNECTING, SUCCESS]));
  });

  it('emits loading, connecting, then success for a found wallet', async () => {
    const found = announce('com.found', 'Found Wallet');
    const t = setup();

    t.api.connect(FOUND_ID, 'r1');

    await vi.waitFor(() => expect(t.stages('r1')).toEqual([LOADING, CONNECTING, SUCCESS]));
    expect(found.methods()).toContain('wallet_requestPermissions');
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
  });

  it('calls the wallet connect in the same task as the provider becoming ready', async () => {
    const t = setup();
    const wallet = fake('popup');
    const provider = deferred<unknown>();
    wallet.getProvider.mockImplementationOnce(() => provider.promise);
    t.api.connect('popup', 'r1');
    await vi.waitFor(() => expect(wallet.getProvider).toHaveBeenCalledOnce());
    await settle();
    expect(wallet.connect).not.toHaveBeenCalled();

    const calledBeforeNextTask = new Promise<boolean>(resolve =>
      setImmediate(() => resolve(wallet.connect.mock.calls.length > 0))
    );
    provider.resolve(wallet.provider);

    expect(await calledBeforeNextTask).toBe(true);
  });
});

describe('connection URI', () => {
  it('shows a QR of the raw URI with the web link on desktop, and records the pending connect', async () => {
    const t = setup();

    t.api.connect('wc:linked', 'r1');

    const uri = uriFor(1);
    await vi.waitFor(() =>
      expect(t.stages('r1')).toStrictEqual([
        LOADING,
        CONNECTING,
        qrStage(uri, formatAppLink(LINKED_WEB_LINK, uri)),
      ])
    );
    expect(readPendingConnect()).toEqual({ walletId: 'wc:linked' });
  });

  it('shows a QR of the raw URI without a web link for a wallet without one', async () => {
    const t = setup();

    t.api.connect('wc:generic', 'r1');

    await vi.waitFor(() =>
      expect(t.stages('r1')).toStrictEqual([LOADING, CONNECTING, qrStage(uriFor(1))])
    );
    expect(readPendingConnect()).toEqual({ walletId: 'wc:generic' });
  });

  it.each([
    { walletId: 'wc:linked', link: (uri: string) => formatAppLink(LINKED_APP_LINK, uri) },
    { walletId: 'wc:generic', link: (uri: string) => uri },
  ])(
    'shows the app link of $walletId on mobile, and records the pending connect',
    async ({ walletId, link }) => {
      onMobile();
      const t = setup();

      t.api.connect(walletId, 'r1');

      const uri = uriFor(1);
      await vi.waitFor(() =>
        expect(t.stages('r1')).toStrictEqual([
          LOADING,
          CONNECTING,
          { stage: 'app-link', uri, link: link(uri) },
        ])
      );
      expect(readPendingConnect()).toEqual({ walletId });
    }
  );

  it('ignores other connector messages', async () => {
    const t = setup();
    t.api.connect('wc:linked', 'r1');
    await vi.waitFor(() => expect(t.stages('r1')).toHaveLength(3));
    const emitter = fake('wc:linked').emitters[0];

    emitter.emit('message', { type: 'connecting' });
    emitter.emit('message', { type: 'other', data: uriFor(9) });

    expect(t.stages('r1')).toHaveLength(3);
  });

  it.each([
    {
      outcome: 'success',
      settle: (call: Deferred<ConnectResult>) =>
        call.resolve({ accounts: [ADDRESS], chainId: BASE_ID }),
    },
    {
      outcome: 'rejection',
      settle: (call: Deferred<ConnectResult>) =>
        call.reject(new UserRejectedRequestError(new Error('no'))),
    },
  ])('removes the pending connect when the attempt ends in $outcome', async ({ settle }) => {
    const t = setup();
    t.api.connect('wc:linked', 'r1');
    const call = await connectCall(fake('wc:linked'), 1);
    expect(readPendingConnect()).toEqual({ walletId: 'wc:linked' });

    settle(call);

    await vi.waitFor(() => expect(t.stages('r1')).toHaveLength(4));
    expect(readPendingConnect()).toBeUndefined();
  });

  it('removes the pending connect when the request is cancelled', async () => {
    const t = setup();
    t.api.connect('wc:linked', 'r1');
    await connectCall(fake('wc:linked'), 1);
    expect(readPendingConnect()).toEqual({ walletId: 'wc:linked' });

    t.api.cancel('r1');

    expect(readPendingConnect()).toBeUndefined();
  });

  it.each(['wc:linked', 'wc:generic'])(
    'keeps the pending connect of a newer attempt for %s when a replaced attempt ends',
    async walletId => {
      const t = setup();
      t.api.connect('wc:linked', 'r1');
      const replaced = await connectCall(fake('wc:linked'), 1);
      t.api.connect(walletId, 'r2');
      await vi.waitFor(() => expect(t.stages('r2')).toHaveLength(3));
      expect(readPendingConnect()).toEqual({ walletId });

      replaced.reject(new Error('Proposal expired'));
      await settle();

      expect(readPendingConnect()).toEqual({ walletId });
    }
  );

  it('stops listening for a URI once the attempt has ended', async () => {
    const t = setup();
    await connected(t, 'wc:linked', 'r1');
    const stages = t.stages('r1');

    fake('wc:linked').emitters[0].emit('message', { type: 'display_uri', data: uriFor(9) });

    expect(t.stages('r1')).toEqual(stages);
    expect(readPendingConnect()).toBeUndefined();
  });
});

describe('adopting a connection', () => {
  it('adopts the wallet connection that has an account, without connecting again', async () => {
    const t = setup();
    await connected(t, 'popup', 'r1');

    t.api.connect('popup', 'r2');

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, SUCCESS]));
    expect(fake('popup').connects).toHaveLength(1);
  });

  it('connects again when the wallet connection has no accounts', async () => {
    const t = setup();
    t.api.connect('popup', 'r1');
    (await connectCall(fake('popup'), 1)).reject(new UserRejectedRequestError(new Error('no')));
    await vi.waitFor(() => expect(t.stages('r1').at(-1)).toEqual(REJECTED));
    t.connector('popup')!.emitter.emit('connect', { accounts: [], chainId: BASE_ID });
    await connected(t, 'wc:generic');
    expect(t.config.state.connections.size).toBe(2);

    t.api.connect('popup', 'r2');

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING]));
    expect(fake('popup').connects).toHaveLength(2);
  });

  it('does not adopt a connection that is being discarded', async () => {
    const t = setup();
    const wallet = fake('wc:linked');
    t.api.connect('wc:linked', 'r1');
    const first = await connectCall(wallet, 1);
    t.api.cancel('r1');
    const provider = deferred<unknown>();
    wallet.getProvider.mockImplementationOnce(() => provider.promise);
    const disconnecting = deferred<void>();
    wallet.disconnect.mockImplementationOnce(() => disconnecting.promise);
    t.api.connect('wc:linked', 'r2');
    await vi.waitFor(() => expect(wallet.getProvider).toHaveBeenCalledTimes(2));

    first.resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await vi.waitFor(() => expect(wallet.disconnect).toHaveBeenCalledOnce());
    provider.resolve(wallet.provider);

    await vi.waitFor(() => expect(t.stages('r2').length).toBeGreaterThanOrEqual(2));
    expect(t.stages('r2').slice(0, 2)).toEqual([LOADING, CONNECTING]);
    expect(t.stages('r2')).not.toContainEqual(SUCCESS);
    disconnecting.resolve();
  });
});

describe('loading the wallet', () => {
  it('finishes with load-failed when the connector fails to load, and Retry loads it again', async () => {
    const t = setup();
    const wallet = fake('popup');
    wallet.load.mockRejectedValueOnce(new Error('chunk failed'));

    t.api.connect('popup', 'r1');

    await vi.waitFor(() =>
      expect(t.stages('r1')).toEqual([
        LOADING,
        { stage: 'error', error: 'load-failed', detail: 'chunk failed' },
      ])
    );
    t.api.connect('popup', 'r2');
    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING]));
    expect(wallet.load).toHaveBeenCalledTimes(2);
  });

  it('evicts the connector when its provider fails, and Retry creates a new one', async () => {
    const t = setup();
    const wallet = fake('wc:linked');
    wallet.getProvider.mockRejectedValueOnce(new Error('init failed'));

    t.api.connect('wc:linked', 'r1');

    await vi.waitFor(() =>
      expect(t.stages('r1')).toEqual([
        LOADING,
        { stage: 'error', error: 'load-failed', detail: 'init failed' },
      ])
    );
    await vi.waitFor(() => expect(t.connector('wc:linked')).toBeUndefined());
    expect(warn).toHaveBeenCalledWith('[wallet] connector-evicted', { walletId: 'wc:linked' });
    const evicted = wallet.emitters[0];
    t.api.connect('wc:linked', 'r2');
    await vi.waitFor(() => expect(t.stages('r2')).toHaveLength(3));
    expect(wallet.load).toHaveBeenCalledTimes(2);
    expect(wallet.emitters).toHaveLength(2);
    expect(t.connector('wc:linked')?.emitter).toBe(wallet.emitters[1]);
    expect(t.connector('wc:linked')?.emitter).not.toBe(evicted);
  });

  it('finishes with load-failed when the provider takes 20 s', async () => {
    useFakeTimers();
    const t = setup();
    fake('popup').getProvider.mockReturnValueOnce(new Promise(() => {}));

    t.api.connect('popup', 'r1');
    await vi.advanceTimersByTimeAsync(19_999);
    expect(t.stages('r1')).toEqual([LOADING]);
    await vi.advanceTimersByTimeAsync(1);

    expect(t.stages('r1')).toEqual([LOADING, { stage: 'error', error: 'load-failed' }]);
    expect(fake('popup').connect).not.toHaveBeenCalled();
  });
});

describe('waiting for the wallet', () => {
  it('waits for a reconnect of the wallet in flight, then adopts its connection', async () => {
    const accounts = deferred<Address[]>();
    const found = announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ eth_accounts: () => accounts.promise })
    );
    const t = setup();
    await vi.waitFor(() => expect(t.connector(FOUND_ID)).toBeDefined());
    const reconnect = reconnectConnector(t.config, t.connector(FOUND_ID)!, 60_000);

    t.api.connect(FOUND_ID, 'r1');
    await settle();
    expect(t.stages('r1')).toEqual([LOADING]);
    accounts.resolve([ADDRESS]);

    await expect(reconnect).resolves.toBe('connected');
    await vi.waitFor(() => expect(t.stages('r1')).toEqual([LOADING, SUCCESS]));
    expect(found.methods()).not.toContain('wallet_requestPermissions');
  });

  it('waits for a disconnect of the wallet in flight', async () => {
    const t = setup();
    await connected(t, 'popup', 'r1');
    const wallet = fake('popup');
    const disconnecting = deferred<void>();
    wallet.disconnect.mockImplementationOnce(() => disconnecting.promise);
    const disconnect = t.api.disconnect('popup');

    t.api.connect('popup', 'r2');
    await settle();
    expect(t.stages('r2')).toEqual([LOADING]);
    disconnecting.resolve();
    await disconnect;

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING]));
    expect(wallet.connects).toHaveLength(2);
  });

  it('waits for the discard of a detached success, then connects the wallet again', async () => {
    const t = setup();
    const wallet = fake('popup');
    t.api.connect('popup', 'r1');
    const detached = await connectCall(wallet, 1);
    t.api.cancel('r1');
    const disconnecting = deferred<void>();
    wallet.disconnect.mockImplementationOnce(() => disconnecting.promise);
    detached.resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await vi.waitFor(() => expect(wallet.disconnect).toHaveBeenCalledOnce());

    t.api.connect('popup', 'r2');
    await settle();
    expect(t.stages('r2')).toEqual([LOADING]);
    disconnecting.resolve();

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING]));
    (await connectCall(wallet, 2)).resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING, SUCCESS]));
    expect(t.summaries()).toEqual([summary('popup')]);
  });

  it('stops waiting for a reconnect after 10 s, logging one warning', async () => {
    useFakeTimers();
    const found = announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ eth_accounts: () => new Promise(() => {}) })
    );
    const t = setup();
    await vi.advanceTimersByTimeAsync(0);
    void reconnectConnector(t.config, t.connector(FOUND_ID)!, 60_000);

    t.api.connect(FOUND_ID, 'r1');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.stages('r1')).toEqual([LOADING]);
    await vi.advanceTimersByTimeAsync(1);

    expect(t.stages('r1')).toEqual([LOADING, CONNECTING]);
    expect(found.methods()).toContain('wallet_requestPermissions');
    expect(warn.mock.calls).toEqual([['[wallet] connect-wait-timeout', { walletId: FOUND_ID }]]);
  });
});

describe('attempts', () => {
  it('starts a new attempt when an injected wallet is picked again, and joins the earlier one on -32002', async () => {
    const permissions = deferred<unknown>();
    const requestPermissions = vi
      .fn<RequestHandler>()
      .mockReturnValueOnce(permissions.promise)
      .mockRejectedValueOnce(new RpcError(-32002, 'Request already pending'));
    announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({ wallet_requestPermissions: requestPermissions })
    );
    const t = setup();
    t.api.connect(FOUND_ID, 'r1');
    await vi.waitFor(() => expect(t.stages('r1')).toEqual([LOADING, CONNECTING]));

    t.api.cancel('r1');
    t.api.connect(FOUND_ID, 'r2');

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING, CONNECTING]));
    expect(requestPermissions).toHaveBeenCalledTimes(2);
    permissions.resolve([{ caveats: [{ value: [ADDRESS] }] }]);
    await vi.waitFor(() =>
      expect(t.stages('r2')).toEqual([LOADING, CONNECTING, CONNECTING, SUCCESS])
    );
    expect(t.stages('r1')).toEqual([LOADING, CONNECTING]);
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
  });

  it('joins the earlier injected attempt when the wallet answers already processing with another code', async () => {
    const alreadyProcessing = new RpcError(-32001, 'Already processing connect. Please wait.');
    const permissions = deferred<unknown>();
    const requestPermissions = vi
      .fn<RequestHandler>()
      .mockReturnValueOnce(permissions.promise)
      .mockRejectedValueOnce(alreadyProcessing);
    const requestAccounts = vi.fn<RequestHandler>().mockRejectedValue(alreadyProcessing);
    announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({
        wallet_requestPermissions: requestPermissions,
        eth_requestAccounts: requestAccounts,
      })
    );
    const t = setup();
    t.api.connect(FOUND_ID, 'r1');
    await vi.waitFor(() => expect(t.stages('r1')).toEqual([LOADING, CONNECTING]));

    t.api.cancel('r1');
    t.api.connect(FOUND_ID, 'r2');

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING, CONNECTING]));
    expect(requestPermissions).toHaveBeenCalledTimes(2);
    expect(requestAccounts).toHaveBeenCalledOnce();
    permissions.resolve([{ caveats: [{ value: [ADDRESS] }] }]);
    await vi.waitFor(() =>
      expect(t.stages('r2')).toEqual([LOADING, CONNECTING, CONNECTING, SUCCESS])
    );
    expect(t.stages('r1')).toEqual([LOADING, CONNECTING]);
    expect(t.summaries()).toEqual([summary(FOUND_ID)]);
  });

  it('joins the popup attempt in flight when the wallet is picked again, emitting its stage again', async () => {
    const t = setup();
    const wallet = fake('popup');
    t.api.connect('popup', 'r1');
    const call = await connectCall(wallet, 1);

    t.api.cancel('r1');
    t.api.connect('popup', 'r2');

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([CONNECTING]));
    call.resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await vi.waitFor(() => expect(t.stages('r2')).toEqual([CONNECTING, SUCCESS]));
    expect(wallet.connect).toHaveBeenCalledOnce();
    expect(t.stages('r1')).toEqual([LOADING, CONNECTING]);
    expect(t.summaries()).toEqual([summary('popup')]);
  });

  it('joins a popup attempt that was cancelled while loading, which then connects', async () => {
    const t = setup();
    const wallet = fake('popup');
    const provider = deferred<unknown>();
    wallet.getProvider.mockImplementationOnce(() => provider.promise);
    t.api.connect('popup', 'r1');
    await vi.waitFor(() => expect(wallet.getProvider).toHaveBeenCalledOnce());

    t.api.cancel('r1');
    t.api.connect('popup', 'r2');
    provider.resolve(wallet.provider);

    await vi.waitFor(() => expect(t.stages('r2')).toEqual([LOADING, CONNECTING]));
    expect(t.stages('r1')).toEqual([LOADING]);
    expect(wallet.load).toHaveBeenCalledOnce();
    expect(wallet.connect).toHaveBeenCalledOnce();
  });

  it('starts a new WalletConnect attempt on the same connector when picked again, and the replaced attempt emits nothing', async () => {
    const t = setup();
    const wallet = fake('wc:linked');
    t.api.connect('wc:linked', 'r1');
    const first = await connectCall(wallet, 1);

    t.api.cancel('r1');
    t.api.connect('wc:linked', 'r2');

    const firstUri = uriFor(1);
    const secondUri = uriFor(2);
    await vi.waitFor(() =>
      expect(t.stages('r2')).toEqual([
        LOADING,
        CONNECTING,
        qrStage(secondUri, formatAppLink(LINKED_WEB_LINK, secondUri)),
      ])
    );
    expect(wallet.connect).toHaveBeenCalledTimes(2);
    expect(wallet.emitters).toHaveLength(1);
    expect(t.stages('r1')).toEqual([
      LOADING,
      CONNECTING,
      qrStage(firstUri, formatAppLink(LINKED_WEB_LINK, firstUri)),
    ]);
    const progress = t.options.onConnectProgress.mock.calls.length;

    first.reject(new Error('Proposal expired'));
    await settle();

    expect(t.options.onConnectProgress).toHaveBeenCalledTimes(progress);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      '[wallet] connect-detached-failed',
      expect.objectContaining({ walletId: 'wc:linked' })
    );
  });

  it('never calls the wallet connect when cancelled while loading', async () => {
    const t = setup();
    const wallet = fake('popup');
    const provider = deferred<unknown>();
    wallet.getProvider.mockImplementationOnce(() => provider.promise);
    const statuses: string[] = [];
    t.config.subscribe(
      state => state.status,
      status => statuses.push(status)
    );
    t.api.connect('popup', 'r1');
    await vi.waitFor(() => expect(wallet.getProvider).toHaveBeenCalledOnce());

    t.api.cancel('r1');
    provider.resolve(wallet.provider);
    await settle();

    expect(wallet.connect).not.toHaveBeenCalled();
    expect(t.stages('r1')).toEqual([LOADING]);
    expect(statuses).not.toContain('connecting');
    expect(warn).not.toHaveBeenCalled();
  });

  it('never calls the wallet connect when cancelled before the wallet is loaded', async () => {
    const t = setup();
    const wallet = fake('popup');

    t.api.connect('popup', 'r1');
    t.api.cancel('r1');
    await settle();

    expect(wallet.connect).not.toHaveBeenCalled();
    expect(t.stages('r1')).toEqual([LOADING]);
  });

  it('resets the wagmi status when cancelled while connecting, so another wallet can connect itself', async () => {
    const found = announce('com.found', 'Found Wallet');
    const t = setup();
    await vi.waitFor(() => expect(t.connector(FOUND_ID)).toBeDefined());
    t.api.connect('popup', 'r1');
    await connectCall(fake('popup'), 1);
    expect(t.config.state.status).toBe('connecting');

    t.api.cancel('r1');

    expect(t.config.state.status).toBe('disconnected');
    found.emit('accountsChanged', [ADDRESS]);
    await vi.waitFor(() => expect(t.summaries()).toEqual([summary(FOUND_ID)]));
  });

  it('resets the wagmi status to connected when cancelled while another wallet is connected', async () => {
    const t = setup();
    await connected(t, 'wc:generic');
    t.api.connect('popup', 'r1');
    await connectCall(fake('popup'), 1);
    expect(t.config.state.status).toBe('connecting');

    t.api.cancel('r1');

    expect(t.config.state.status).toBe('connected');
  });

  it('ignores a cancel for a request that is not attached', async () => {
    const t = setup();
    t.api.connect('popup', 'r1');
    const call = await connectCall(fake('popup'), 1);

    t.api.cancel('r0');
    call.resolve({ accounts: [ADDRESS], chainId: BASE_ID });

    await vi.waitFor(() => expect(t.stages('r1')).toEqual([LOADING, CONNECTING, SUCCESS]));
  });

  it('detaches the previous request when another wallet is picked', async () => {
    const t = setup();
    t.api.connect('popup', 'r1');
    const popupCall = await connectCall(fake('popup'), 1);

    t.api.connect('wc:generic', 'r2');
    (await connectCall(fake('wc:generic'), 1)).resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await vi.waitFor(() => expect(t.stages('r2').at(-1)).toEqual(SUCCESS));
    popupCall.resolve({ accounts: [ADDRESS], chainId: BASE_ID });

    await vi.waitFor(() => expect(fake('popup').disconnect).toHaveBeenCalledOnce());
    expect(t.stages('r1')).toEqual([LOADING, CONNECTING]);
    await vi.waitFor(() => expect(t.config.state.connections.size).toBe(1));
    expect(t.summaries()).toEqual([summary('wc:generic')]);
  });

  it('disconnects a detached attempt that succeeds, never listing its connection', async () => {
    const t = setup();
    const wallet = fake('popup');
    t.api.connect('popup', 'r1');
    const call = await connectCall(wallet, 1);

    t.api.cancel('r1');
    call.resolve({ accounts: [ADDRESS], chainId: BASE_ID });

    await vi.waitFor(() => expect(wallet.disconnect).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(t.config.state.connections.size).toBe(0));
    expect(t.stages('r1')).toEqual([LOADING, CONNECTING]);
    expect(t.allSummaries().flat()).toEqual([]);
  });

  it('keeps a detached success when a newer attempt for the wallet already succeeded', async () => {
    const t = setup();
    const wallet = fake('wc:linked');
    t.api.connect('wc:linked', 'r1');
    const first = await connectCall(wallet, 1);
    t.api.cancel('r1');
    t.api.connect('wc:linked', 'r2');
    (await connectCall(wallet, 2)).resolve({ accounts: [ADDRESS], chainId: BASE_ID });
    await vi.waitFor(() => expect(t.stages('r2').at(-1)).toEqual(SUCCESS));

    first.resolve({ accounts: [SECOND], chainId: BASE_ID });
    await settle();

    expect(wallet.disconnect).not.toHaveBeenCalled();
    expect(t.summaries()).toEqual([summary('wc:linked', { accounts: [SECOND] })]);
  });

  it('emits nothing when a detached attempt fails, logging one warning', async () => {
    const t = setup();
    t.api.connect('popup', 'r1');
    const call = await connectCall(fake('popup'), 1);

    t.api.cancel('r1');
    call.reject(new Error('popup closed'));
    await settle();

    expect(t.stages('r1')).toEqual([LOADING, CONNECTING]);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      '[wallet] connect-detached-failed',
      expect.objectContaining({ walletId: 'popup' })
    );
  });
});

describe('connect errors', () => {
  it('finishes with rejected when the user rejects', async () => {
    const t = setup();
    t.api.connect('popup', 'r1');

    (await connectCall(fake('popup'), 1)).reject(new UserRejectedRequestError(new Error('no')));

    await vi.waitFor(() => expect(t.stages('r1')).toEqual([LOADING, CONNECTING, REJECTED]));
  });

  it('finishes with pending-request on -32002 when there is no earlier attempt to join', async () => {
    announce(
      'com.found',
      'Found Wallet',
      fakeEip1193({
        wallet_requestPermissions: () =>
          Promise.reject(new RpcError(-32002, 'Request already pending')),
      })
    );
    const t = setup();

    t.api.connect(FOUND_ID, 'r1');

    await vi.waitFor(() =>
      expect(t.stages('r1')).toEqual([
        LOADING,
        CONNECTING,
        { stage: 'error', error: 'pending-request', detail: 'Request already pending' },
      ])
    );
  });

  it('finishes with no-accounts and disconnects when the wallet gives no accounts', async () => {
    const t = setup();
    const wallet = fake('popup');
    t.api.connect('popup', 'r1');

    (await connectCall(wallet, 1)).resolve({ accounts: [], chainId: BASE_ID });

    await vi.waitFor(() =>
      expect(t.stages('r1')).toEqual([
        LOADING,
        CONNECTING,
        { stage: 'error', error: 'no-accounts' },
      ])
    );
    expect(wallet.disconnect).toHaveBeenCalledOnce();
    expect(t.config.state.connections.size).toBe(0);
  });

  it('finishes with unknown and the short message for any other error', async () => {
    const t = setup();
    t.api.connect('popup', 'r1');

    (await connectCall(fake('popup'), 1)).reject(
      new BaseError('Wallet exploded', { details: 'stack trace' })
    );

    await vi.waitFor(() =>
      expect(t.stages('r1')).toEqual([
        LOADING,
        CONNECTING,
        { stage: 'error', error: 'unknown', detail: 'Wallet exploded' },
      ])
    );
  });
});

describe('disconnect', () => {
  it("disconnects the wallet's connector and removes its connection", async () => {
    const t = setup();
    await connected(t, 'popup');

    await t.api.disconnect('popup');

    expect(fake('popup').disconnect).toHaveBeenCalledOnce();
    expect(t.config.state.connections.size).toBe(0);
    expect(t.summaries()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('removes the connection when the wallet disconnect rejects, logging one warning', async () => {
    const t = setup();
    await connected(t, 'popup');
    const error = new Error('disconnect failed');
    fake('popup').disconnect.mockRejectedValueOnce(error);

    await expect(t.api.disconnect('popup')).resolves.toBeUndefined();

    expect(t.config.state.connections.size).toBe(0);
    expect(t.summaries()).toEqual([]);
    expect(warn.mock.calls).toEqual([['[wallet] disconnect-failed', { walletId: 'popup', error }]]);
  });

  it('resolves after 3 s when the wallet disconnect hangs, removing the connection', async () => {
    const t = setup();
    await connected(t, 'popup');
    useFakeTimers();
    fake('popup').disconnect.mockReturnValueOnce(new Promise(() => {}));
    const resolved = vi.fn();

    void t.api.disconnect('popup').then(resolved);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(resolved).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(resolved).toHaveBeenCalledOnce();
    expect(t.config.state.connections.size).toBe(0);
  });

  it('keeps a connection another wallet makes while a disconnect is pending', async () => {
    const t = setup();
    await connected(t, 'popup');
    const disconnecting = deferred<void>();
    fake('popup').disconnect.mockImplementationOnce(() => disconnecting.promise);
    const disconnect = t.api.disconnect('popup');

    await connected(t, 'wc:generic');
    disconnecting.resolve();
    await disconnect;

    expect([...t.config.state.connections.keys()]).toEqual([t.connector('wc:generic')?.uid]);
    expect(t.summaries()).toEqual([summary('wc:generic')]);
  });

  it('keeps a connection another wallet makes after a disconnect timed out, when the wallet disconnect resolves late', async () => {
    const t = setup();
    await connected(t, 'popup');
    useFakeTimers();
    const disconnecting = deferred<void>();
    fake('popup').disconnect.mockImplementationOnce(() => disconnecting.promise);
    const disconnect = t.api.disconnect('popup');
    await vi.advanceTimersByTimeAsync(3_000);
    await disconnect;

    await connected(t, 'wc:generic');
    disconnecting.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect([...t.config.state.connections.keys()]).toEqual([t.connector('wc:generic')?.uid]);
    expect(t.summaries()).toEqual([summary('wc:generic')]);
  });

  it('keeps a change to another connection made while a disconnect is pending', async () => {
    const t = setup();
    await connected(t, 'popup');
    await connected(t, 'wc:generic');
    const disconnecting = deferred<void>();
    fake('popup').disconnect.mockImplementationOnce(() => disconnecting.promise);
    const disconnect = t.api.disconnect('popup');

    fake('wc:generic').emitters[0].emit('change', { accounts: [SECOND] });
    disconnecting.resolve();
    await disconnect;

    expect(t.summaries()).toEqual([summary('wc:generic', { accounts: [SECOND] })]);
  });

  it('lets the wallet connect itself again after it is disconnected', async () => {
    const t = setup();
    await connected(t, 'popup');
    await t.api.disconnect('popup');

    fake('popup').emitters[0].emit('connect', { accounts: [SECOND], chainId: BASE_ID });

    expect(t.summaries()).toEqual([summary('popup', { accounts: [SECOND] })]);
  });

  it('evicts a WalletConnect wallet whose disconnect fails, clearing its storage', async () => {
    const t = setup();
    await connected(t, 'wc:linked');
    localStorage.setItem('wagmi.wc:linked.wc:linked.requestedChains', '[8453]');
    fake('wc:linked').disconnect.mockRejectedValueOnce(new Error('disconnect failed'));

    await t.api.disconnect('wc:linked');

    expect(t.config.state.connections.size).toBe(0);
    expect(t.connector('wc:linked')).toBeUndefined();
    expect(localStorage.getItem('wagmi.wc:linked.wc:linked.requestedChains')).toBeNull();
    expect(warn).toHaveBeenCalledWith('[wallet] connector-evicted', { walletId: 'wc:linked' });
  });

  it('keeps the connector of a popup wallet whose disconnect fails', async () => {
    const t = setup();
    await connected(t, 'popup');
    const connector = t.connector('popup');
    fake('popup').disconnect.mockRejectedValueOnce(new Error('disconnect failed'));

    await t.api.disconnect('popup');

    expect(t.config.state.connections.size).toBe(0);
    expect(t.connector('popup')).toBe(connector);
    expect(warn).not.toHaveBeenCalledWith('[wallet] connector-evicted', expect.anything());
  });

  it('keeps the connector of a found wallet whose disconnect fails', async () => {
    const found = announce('com.found', 'Found Wallet');
    const t = setup();
    t.api.connect(FOUND_ID, 'r1');
    await vi.waitFor(() => expect(t.stages('r1').at(-1)).toEqual(SUCCESS));
    const connector = t.connector(FOUND_ID);
    found.removeListener.mockImplementation(() => {
      throw new Error('provider gone');
    });

    await t.api.disconnect(FOUND_ID);

    expect(t.config.state.connections.size).toBe(0);
    expect(t.connector(FOUND_ID)).toBe(connector);
    expect(warn).toHaveBeenCalledWith(
      '[wallet] disconnect-failed',
      expect.objectContaining({ walletId: FOUND_ID })
    );
    expect(warn).not.toHaveBeenCalledWith('[wallet] connector-evicted', expect.anything());
  });

  it('does nothing for a wallet without a connection, creating no connector', async () => {
    const t = setup();

    await expect(t.api.disconnect('popup')).resolves.toBeUndefined();

    expect(fake('popup').load).not.toHaveBeenCalled();
    expect(t.config.connectors).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('switchChain', () => {
  it("switches the active wallet's connector even when wagmi's current connection is another", async () => {
    const t = setup();
    await connected(t, 'popup');
    await connected(t, 'wc:generic');
    expect(t.config.state.current).toBe(t.connector('wc:generic')?.uid);
    t.options.getActiveWalletId.mockReturnValue('popup');

    await t.api.switchChain('arbitrum');

    expect(fake('popup').switchChain).toHaveBeenCalledExactlyOnceWith(ARBITRUM_ID);
    expect(fake('wc:generic').switchChain).not.toHaveBeenCalled();
    expect(t.summaries()).toEqual([
      summary('popup', { networkChainId: ARBITRUM_ID, chainId: 'arbitrum' }),
      summary('wc:generic'),
    ]);
  });

  it('throws ConnectorNotConnectedError when there is no active wallet', async () => {
    const t = setup();
    await connected(t, 'popup');

    await expect(t.api.switchChain('arbitrum')).rejects.toBeInstanceOf(ConnectorNotConnectedError);
    expect(fake('popup').switchChain).not.toHaveBeenCalled();
  });

  it('throws ConnectorNotConnectedError when the active wallet has no connection', async () => {
    const t = setup();
    await connected(t, 'wc:generic');
    t.options.getActiveWalletId.mockReturnValue('popup');

    await expect(t.api.switchChain('arbitrum')).rejects.toBeInstanceOf(ConnectorNotConnectedError);
    expect(fake('wc:generic').switchChain).not.toHaveBeenCalled();
  });
});

describe('getConnectedViemClient', () => {
  it("returns a client for the active wallet's first account and provider, without retries", async () => {
    const t = setup();
    await connected(t, 'popup');
    await connected(t, 'wc:generic');
    t.options.getActiveWalletId.mockReturnValue('popup');

    const client = await t.api.getConnectedViemClient();

    expect(client.account?.address).toBe(ADDRESS);
    expect(client.transport.retryCount).toBe(0);
    await expect(client.request({ method: 'eth_chainId' })).resolves.toBe('0x2105');
    expect(fake('popup').provider.request).toHaveBeenCalledOnce();
    expect(fake('wc:generic').provider.request).not.toHaveBeenCalled();
  });

  it('creates a new client on every call', async () => {
    const t = setup();
    await connected(t, 'popup');
    t.options.getActiveWalletId.mockReturnValue('popup');

    const first = await t.api.getConnectedViemClient();
    const second = await t.api.getConnectedViemClient();

    expect(second).not.toBe(first);
  });

  it('throws ConnectorNotConnectedError when there is no active wallet', async () => {
    const t = setup();
    await connected(t, 'popup');

    await expect(t.api.getConnectedViemClient()).rejects.toBeInstanceOf(ConnectorNotConnectedError);
  });

  it('throws ConnectorNotConnectedError when the active wallet has no connection', async () => {
    const t = setup();
    await connected(t, 'wc:generic');
    t.options.getActiveWalletId.mockReturnValue('popup');

    await expect(t.api.getConnectedViemClient()).rejects.toBeInstanceOf(ConnectorNotConnectedError);
  });
});

describe('withProviderWrapper', () => {
  function wrapper() {
    const request = vi.fn(async () => '0xa4b1');
    const wrap = vi.fn((_provider: EIP1193Provider) => ({ request }) as unknown as EIP1193Provider);
    return { wrap, request };
  }

  async function connectedPopup() {
    const t = setup();
    await connected(t, 'popup');
    t.options.getActiveWalletId.mockReturnValue('popup');
    return t;
  }

  it('wraps the provider of clients created while the callback runs, and not of a client created before', async () => {
    const t = await connectedPopup();
    const { wrap, request } = wrapper();
    const before = await t.api.getConnectedViemClient();

    const inside = await t.api.withProviderWrapper(wrap, async () => {
      const client = await t.api.getConnectedViemClient();
      return {
        client,
        wrapped: await client.request({ method: 'eth_chainId' }),
        unwrapped: await before.request({ method: 'eth_chainId' }),
      };
    });

    expect(inside.client).not.toBe(before);
    expect(wrap).toHaveBeenCalledExactlyOnceWith(fake('popup').provider);
    expect(inside.wrapped).toBe('0xa4b1');
    expect(inside.unwrapped).toBe('0x2105');
    expect(request).toHaveBeenCalledOnce();
  });

  it('returns the result of the callback', async () => {
    const t = await connectedPopup();

    await expect(t.api.withProviderWrapper(wrapper().wrap, async () => 'done')).resolves.toBe(
      'done'
    );
  });

  it('stops wrapping once the callback has finished', async () => {
    const t = await connectedPopup();
    const { wrap, request } = wrapper();
    await t.api.withProviderWrapper(wrap, async () => {});

    const client = await t.api.getConnectedViemClient();

    await expect(client.request({ method: 'eth_chainId' })).resolves.toBe('0x2105');
    expect(wrap).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('stops wrapping once the callback has thrown', async () => {
    const t = await connectedPopup();
    const { wrap } = wrapper();
    const error = new Error('simulation failed');

    await expect(
      t.api.withProviderWrapper(wrap, async () => {
        throw error;
      })
    ).rejects.toBe(error);
    const client = await t.api.getConnectedViemClient();

    await expect(client.request({ method: 'eth_chainId' })).resolves.toBe('0x2105');
    expect(wrap).not.toHaveBeenCalled();
  });
});

describe('WalletConnect request deep link', () => {
  it('is written to the wallet storage after a mobile app-link connect', async () => {
    onMobile();
    const t = setup();
    await walletKeyValueStorage('wc:linked').removeItem(DEEP_LINK_KEY);

    await connected(t, 'wc:linked', 'r1');

    expect(t.stages('r1')[2]).toMatchObject({ stage: 'app-link' });
    await vi.waitFor(async () =>
      expect(await walletKeyValueStorage('wc:linked').getItem(DEEP_LINK_KEY)).toEqual({
        href: LINKED_APP_LINK,
        name: 'Linked Wallet',
      })
    );
  });

  it('is not written for a wallet without an app link', async () => {
    onMobile();
    const t = setup();

    await connected(t, 'wc:generic', 'r1');

    expect(t.stages('r1')[2]).toMatchObject({ stage: 'app-link' });
    expect(walletKeyValueStorage).not.toHaveBeenCalled();
    expect(await walletKeyValueStorage('wc:generic').getItem(DEEP_LINK_KEY)).toBeUndefined();
  });

  it('is not written after a desktop QR connect', async () => {
    const t = setup();

    await connected(t, 'wc:linked', 'r1');

    expect(t.stages('r1')[2]).toMatchObject({ stage: 'qr' });
    expect(walletKeyValueStorage).not.toHaveBeenCalled();
  });

  it('logs one warning when writing it fails, and still reports success', async () => {
    onMobile();
    const error = new Error('quota exceeded');
    vi.mocked(walletKeyValueStorage).mockReturnValueOnce({
      getKeys: async () => [],
      getEntries: async () => [],
      getItem: async () => undefined,
      setItem: () => Promise.reject(error),
      removeItem: async () => {},
    });
    const t = setup();

    await connected(t, 'wc:linked', 'r1');

    await vi.waitFor(() =>
      expect(warn.mock.calls).toEqual([
        ['[wallet] deep-link-write-failed', { walletId: 'wc:linked', error }],
      ])
    );
  });
});
