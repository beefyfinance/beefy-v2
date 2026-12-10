// @vitest-environment happy-dom

import type { Config, Connector, ConnectorEventMap } from '@wagmi/core';
import { createConfig, mock } from '@wagmi/core';
import { createEmitter } from '@wagmi/core/internal';
import type { Address, EIP1193Provider } from 'viem';
import { http } from 'viem';
import { mainnet } from 'viem/chains';
import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveredWallet } from './discovery/discovery-types.ts';
import type { Platform } from './platform.ts';
import type { Registry } from './registry.ts';
import { createRegistry } from './registry.ts';
import type { InstallLink, WalletDefinition, WalletOption } from './registry-types.ts';
import type * as StorageModule from './wagmi/storage.ts';

type DiscoveryListener = (wallets: DiscoveredWallet[]) => void;

const storage = vi.hoisted(() => ({
  clearKeyValue: vi.fn<(walletId: string) => Promise<void>>(),
}));

vi.mock('./wagmi/storage.ts', async importOriginal => {
  const actual = await importOriginal<typeof StorageModule>();
  return { ...actual, clearWalletKeyValueStorage: storage.clearKeyValue };
});

const ADDRESS: Address = '0x1111111111111111111111111111111111111111';
const SECOND: Address = '0x2222222222222222222222222222222222222222';

const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;

const DESKTOP: Platform = { mobile: false, os: 'other' };
const IOS: Platform = { mobile: true, os: 'ios' };
const ANDROID: Platform = { mobile: true, os: 'android' };

const CHROME: InstallLink = { store: 'chrome', url: 'https://chrome.example/metamask' };
const APP_STORE: InstallLink = { store: 'app-store', url: 'https://apps.example/metamask' };
const PLAY_STORE: InstallLink = { store: 'play-store', url: 'https://play.example/metamask' };
const WEB: InstallLink = { store: 'web', url: 'https://metamask.example' };

const GENERIC: WalletDefinition = {
  id: 'wc:generic',
  name: 'Generic',
  icon: 'generic.svg',
  loadConnector: vi.fn(),
  platforms: { desktop: { connect: 'qr' }, mobile: { connect: 'app-link' } },
};
const POPUP: WalletDefinition = {
  id: 'popup',
  name: 'Popup Wallet',
  icon: 'popup.svg',
  loadConnector: vi.fn(),
  platforms: { desktop: { connect: 'popup' }, mobile: { connect: 'popup' } },
};
const METAMASK: WalletDefinition = {
  id: 'wc:metamask',
  name: 'MetaMask',
  icon: 'metamask.svg',
  rdns: 'io.metamask',
  loadConnector: vi.fn(),
  platforms: {
    desktop: { connect: 'qr', install: [CHROME, APP_STORE, PLAY_STORE, WEB] },
    mobile: {
      connect: 'app-link',
      appLink: 'metamask://',
      install: [CHROME, APP_STORE, PLAY_STORE, WEB],
    },
  },
};
const SHARED_FIRST: WalletDefinition = {
  id: 'wc:shared-first',
  name: 'Shared First',
  icon: 'shared-first.svg',
  rdns: 'com.shared',
  loadConnector: vi.fn(),
  platforms: { desktop: { connect: 'qr' }, mobile: { connect: 'qr' } },
};
const SHARED_SECOND: WalletDefinition = {
  id: 'wc:shared-second',
  name: 'Shared Second',
  icon: 'shared-second.svg',
  rdns: 'com.shared',
  loadConnector: vi.fn(),
  platforms: { desktop: { connect: 'popup' }, mobile: { connect: 'popup' } },
};
const DEFINITIONS = [GENERIC, POPUP, METAMASK, SHARED_FIRST, SHARED_SECOND];

const MATCHING_ORDER = [
  'injected:cdc',
  'injected:trust',
  'injected:binance',
  'injected:core',
  'injected:bitget',
  'injected:okx',
  'injected:rabby',
  'injected:coinbase',
  'injected:metamask',
  'injected:browser',
];

let warn: MockInstance<typeof console.warn>;

function fakeProvider(): EIP1193Provider {
  return { request: vi.fn(), on: vi.fn() } as unknown as EIP1193Provider;
}

function respondingProvider() {
  const on = vi.fn<(event: string, listener: (...args: unknown[]) => void) => void>();
  const request = vi.fn(async ({ method }: { method: string }) =>
    method === 'eth_chainId' ? '0x1' : [ADDRESS]
  );
  const provider = { request, on, removeListener: vi.fn() } as unknown as EIP1193Provider;
  const accountsChangedListener = () =>
    vi.waitFor(() => {
      const listener = on.mock.calls.find(([event]) => event === 'accountsChanged')?.[1];
      expect(listener).toBeDefined();
      return listener!;
    });
  return { provider, accountsChangedListener };
}

function testConfig(): Config {
  return createConfig({
    chains: [mainnet],
    transports: { [mainnet.id]: http() },
    connectors: [],
    multiInjectedProviderDiscovery: false,
    storage: null,
  });
}

function withMockConnector(definition: WalletDefinition) {
  return { ...definition, loadConnector: vi.fn(async () => mock({ accounts: [ADDRESS] })) };
}

function announced(rdns: string, name: string, provider = fakeProvider()): DiscoveredWallet {
  return { id: `eip6963:${rdns}`, name, icon: ICON, rdns, provider, source: 'eip6963' };
}

function injectedWallet(id: string, name: string, rdns?: string): DiscoveredWallet {
  return { id, name, icon: ICON, rdns, provider: fakeProvider(), source: 'injected' };
}

function fakeDiscovery(initial: DiscoveredWallet[]) {
  const listeners: DiscoveryListener[] = [];
  let wallets = initial;
  return {
    subscribe(listener: DiscoveryListener) {
      listeners.push(listener);
      listener(wallets);
    },
    emit(next: DiscoveredWallet[]) {
      wallets = next;
      for (const listener of listeners) {
        listener(wallets);
      }
    },
  };
}

function setup({
  found = [],
  platform = DESKTOP,
  definitions = DEFINITIONS,
}: {
  found?: DiscoveredWallet[];
  platform?: Platform;
  definitions?: WalletDefinition[];
} = {}) {
  const discovery = fakeDiscovery(found);
  const config = testConfig();
  const registry = createRegistry({ definitions, discovery, platform, config });
  return { config, discovery, registry };
}

function connectorIds(config: Config) {
  return config.connectors.map(({ id }) => id);
}

function replacementFor(config: Config, old: Connector) {
  return vi.waitFor(() => {
    expect(config.connectors).toHaveLength(1);
    expect(config.connectors[0].uid).not.toBe(old.uid);
    return config.connectors[0];
  });
}

function selfConnect(connector: Connector, accounts: readonly Address[] = [ADDRESS]) {
  connector.emitter.emit('connect', { accounts, chainId: mainnet.id });
}

function nextTask() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function localStorageKeys() {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).sort();
}

function optionIds(registry: Registry) {
  return registry.options().map(option => option.id);
}

function findOption(registry: Registry, walletId: string) {
  return registry.options().find(option => option.id === walletId);
}

async function loadConnector(registry: Registry, walletId: string) {
  const entry = registry.getWallet(walletId);
  if (!entry) {
    throw new Error(`no wallet ${walletId}`);
  }
  const createConnector = await entry.loadConnector();
  return createConnector({
    chains: [mainnet],
    emitter: createEmitter<ConnectorEventMap>(walletId),
    providers: [],
    storage: null,
  });
}

beforeEach(() => {
  localStorage.clear();
  storage.clearKeyValue.mockReset().mockResolvedValue(undefined);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createRegistry', () => {
  it('subscribes to discovery without starting it', () => {
    const discovery = { start: vi.fn(), subscribe: vi.fn() };

    createRegistry({
      definitions: DEFINITIONS,
      discovery,
      platform: DESKTOP,
      config: testConfig(),
    });

    expect(discovery.subscribe).toHaveBeenCalledOnce();
    expect(discovery.start).not.toHaveBeenCalled();
  });
});

describe('options', () => {
  it('lists found wallets as installed options provided by the environment', () => {
    const { registry } = setup({
      found: [
        announced('io.rabby', 'Rabby'),
        injectedWallet('injected:okx', 'OKX Wallet', 'com.okex.wallet'),
      ],
    });

    expect(registry.options().slice(0, 2)).toEqual([
      {
        id: 'eip6963:io.rabby',
        name: 'Rabby',
        icon: ICON,
        connect: 'external',
        installed: true,
        install: [],
        providedByEnvironment: true,
      },
      {
        id: 'injected:okx',
        name: 'OKX Wallet',
        icon: ICON,
        connect: 'external',
        installed: true,
        install: [],
        providedByEnvironment: true,
      },
    ]);
  });

  it('hides a static definition while a found wallet shares its rdns', () => {
    const { discovery, registry } = setup({ found: [announced('io.metamask', 'MetaMask')] });

    expect(optionIds(registry)).toContain('eip6963:io.metamask');
    expect(optionIds(registry)).not.toContain('wc:metamask');

    discovery.emit([]);

    expect(optionIds(registry)).toContain('wc:metamask');
  });

  it('hides every static definition sharing a found wallet rdns', () => {
    const { registry } = setup({
      found: [injectedWallet('injected:shared', 'Shared', 'com.shared')],
    });

    expect(optionIds(registry)).toEqual(['injected:shared', 'wc:generic', 'popup', 'wc:metamask']);
  });

  it('lists only the first of the static definitions sharing an rdns', () => {
    const { registry } = setup();

    expect(optionIds(registry)).toEqual(['wc:generic', 'popup', 'wc:metamask', 'wc:shared-first']);
  });

  it('never collapses options without an rdns', () => {
    const { registry } = setup({
      definitions: [GENERIC, POPUP],
      found: [injectedWallet('injected:browser', 'Browser Wallet')],
    });

    expect(optionIds(registry)).toEqual(['injected:browser', 'wc:generic', 'popup']);
  });

  it("gives a static definition's option its group, and found wallets none", () => {
    const { registry } = setup({
      definitions: [GENERIC, { ...POPUP, group: 'more' }],
      found: [injectedWallet('injected:browser', 'Browser Wallet')],
    });

    expect(registry.options().map(({ id, group }) => ({ id, group }))).toEqual([
      { id: 'injected:browser', group: undefined },
      { id: 'wc:generic', group: undefined },
      { id: 'popup', group: 'more' },
    ]);
  });

  it('marks only the option of an any-wallet definition as any-wallet', () => {
    const { registry } = setup({
      definitions: [{ ...GENERIC, anyWallet: true }, POPUP],
      found: [injectedWallet('injected:browser', 'Browser Wallet')],
    });

    expect(registry.options().map(({ id, anyWallet }) => ({ id, anyWallet }))).toEqual([
      { id: 'injected:browser', anyWallet: undefined },
      { id: 'wc:generic', anyWallet: true },
      { id: 'popup', anyWallet: undefined },
    ]);
  });

  it('marks an option whose platform behaviour has a web link as having a web app', () => {
    const withWebApp: WalletDefinition = {
      ...METAMASK,
      platforms: {
        desktop: { connect: 'qr', webLink: 'https://app.example/' },
        mobile: { connect: 'app-link' },
      },
    };
    const desktop = setup({ definitions: [withWebApp, POPUP] }).registry;
    const mobile = setup({ platform: IOS, definitions: [withWebApp] }).registry;

    expect(findOption(desktop, 'wc:metamask')?.webApp).toBe(true);
    expect(findOption(desktop, 'popup')?.webApp).toBeUndefined();
    expect(findOption(mobile, 'wc:metamask')?.webApp).toBeUndefined();
  });

  it('lists a found wallet outside the group of the static definition it hides', () => {
    const { registry } = setup({
      definitions: [GENERIC, { ...METAMASK, group: 'more' }],
      found: [announced('io.metamask', 'MetaMask')],
    });

    expect(registry.options().map(({ id, group }) => ({ id, group }))).toEqual([
      { id: 'eip6963:io.metamask', group: undefined },
      { id: 'wc:generic', group: undefined },
    ]);
  });

  it.each([
    { name: 'desktop', platform: DESKTOP, connect: 'qr', install: [CHROME] },
    { name: 'iOS', platform: IOS, connect: 'app-link', install: [APP_STORE, WEB] },
    { name: 'Android', platform: ANDROID, connect: 'app-link', install: [PLAY_STORE, WEB] },
  ])(
    'gives a static definition the connect mode and install links for $name',
    ({ platform, connect, install }) => {
      const { registry } = setup({ platform });

      expect(findOption(registry, 'wc:metamask')).toEqual({
        id: 'wc:metamask',
        name: 'MetaMask',
        icon: 'metamask.svg',
        connect,
        installed: false,
        install,
        providedByEnvironment: false,
      });
    }
  );

  it('keeps the install link order of the definition', () => {
    const reordered: WalletDefinition = {
      ...METAMASK,
      platforms: {
        desktop: { connect: 'qr' },
        mobile: { connect: 'app-link', install: [WEB, PLAY_STORE, CHROME, APP_STORE] },
      },
    };
    const { registry } = setup({ platform: ANDROID, definitions: [reordered] });

    expect(findOption(registry, 'wc:metamask')?.install).toEqual([WEB, PLAY_STORE]);
  });

  it('gives no install links when the platform behaviour has none', () => {
    const { registry } = setup({ platform: IOS });

    expect(findOption(registry, 'popup')).toMatchObject({ connect: 'popup', install: [] });
  });

  it('lists announced wallets in arrival order, then injected wallets, then static definitions', () => {
    const { registry } = setup({
      found: [
        announced('io.zerion', 'Zerion'),
        announced('app.phantom', 'Phantom'),
        injectedWallet('injected:metamask', 'MetaMask'),
        injectedWallet('injected:coinbase', 'Coinbase Wallet'),
      ],
    });

    expect(optionIds(registry)).toEqual([
      'eip6963:io.zerion',
      'eip6963:app.phantom',
      'injected:coinbase',
      'injected:metamask',
      'wc:generic',
      'popup',
      'wc:metamask',
      'wc:shared-first',
    ]);
  });

  it('lists injected wallets in matching-list order whatever order discovery gives them', () => {
    const { registry } = setup({
      definitions: [],
      found: [...MATCHING_ORDER].reverse().map(id => injectedWallet(id, id)),
    });

    expect(optionIds(registry)).toEqual(MATCHING_ORDER);
  });

  it('lists Browser Wallet last of all when any wallet was announced', () => {
    const { registry } = setup({
      found: [
        announced('io.rabby', 'Rabby'),
        injectedWallet('injected:okx', 'OKX Wallet'),
        injectedWallet('injected:browser', 'Browser Wallet'),
      ],
    });

    expect(optionIds(registry)).toEqual([
      'eip6963:io.rabby',
      'injected:okx',
      'wc:generic',
      'popup',
      'wc:metamask',
      'wc:shared-first',
      'injected:browser',
    ]);
  });

  it('lists Browser Wallet before the static definitions when no wallet was announced', () => {
    const { registry } = setup({
      found: [
        injectedWallet('injected:browser', 'Browser Wallet'),
        injectedWallet('injected:okx', 'OKX Wallet'),
      ],
    });

    expect(optionIds(registry)).toEqual([
      'injected:okx',
      'injected:browser',
      'wc:generic',
      'popup',
      'wc:metamask',
      'wc:shared-first',
    ]);
  });

  it('gives options that survive a structured clone', () => {
    const { registry } = setup({
      platform: ANDROID,
      found: [
        announced('io.rabby', 'Rabby'),
        injectedWallet('injected:okx', 'OKX Wallet', 'com.okex.wallet'),
      ],
    });
    const options = registry.options();

    expect(options.map(option => option.id)).toEqual(
      expect.arrayContaining(['eip6963:io.rabby', 'injected:okx', 'wc:metamask'])
    );
    expect(structuredClone(options)).toStrictEqual(options);
  });
});

describe('getWallet', () => {
  it('returns a static definition as an entry not installed or provided by the environment', () => {
    const { registry } = setup();

    expect(registry.getWallet('wc:metamask')).toEqual({
      ...METAMASK,
      providedByEnvironment: false,
      installed: false,
    });
  });

  it('returns static definitions hidden from the options by the rdns collapse', () => {
    const { registry } = setup({ found: [announced('io.metamask', 'MetaMask')] });

    expect(registry.getWallet('wc:metamask')).toEqual({
      ...METAMASK,
      providedByEnvironment: false,
      installed: false,
    });
    expect(registry.getWallet('wc:shared-second')?.id).toBe('wc:shared-second');
  });

  it('returns a found wallet as an installed entry provided by the environment', () => {
    const { registry } = setup({ found: [announced('io.rabby', 'Rabby')] });

    expect(registry.getWallet('eip6963:io.rabby')).toEqual({
      id: 'eip6963:io.rabby',
      name: 'Rabby',
      icon: ICON,
      rdns: 'io.rabby',
      loadConnector: expect.any(Function),
      platforms: { desktop: { connect: 'external' }, mobile: { connect: 'external' } },
      providedByEnvironment: true,
      installed: true,
    });
  });

  it('returns undefined for unknown ids and browser wallet ids not found', () => {
    const { registry } = setup({ found: [announced('io.rabby', 'Rabby')] });

    expect(registry.getWallet('eip6963:io.rabby')).toBeDefined();
    expect(registry.getWallet('wc:unknown')).toBeUndefined();
    expect(registry.getWallet('eip6963:io.zerion')).toBeUndefined();
    expect(registry.getWallet('injected:okx')).toBeUndefined();
  });

  it('returns undefined for a found wallet once discovery no longer finds it', () => {
    const { discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });

    expect(registry.getWallet('eip6963:io.rabby')).toBeDefined();

    discovery.emit([]);

    expect(registry.getWallet('eip6963:io.rabby')).toBeUndefined();
  });
});

describe('found wallet connector', () => {
  it('is an injected connector bound to the found provider', async () => {
    const provider = fakeProvider();
    const { registry } = setup({ found: [announced('io.rabby', 'Rabby', provider)] });

    const connector = await loadConnector(registry, 'eip6963:io.rabby');

    expect(connector.type).toBe('injected');
    expect(connector.id).toBe('eip6963:io.rabby');
    expect(connector.name).toBe('Rabby');
    await expect(connector.getProvider()).resolves.toBe(provider);
  });

  it('is bound to the provider discovery found most recently', async () => {
    const latest = fakeProvider();
    const { discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });

    discovery.emit([announced('io.rabby', 'Rabby', latest)]);
    const connector = await loadConnector(registry, 'eip6963:io.rabby');

    await expect(connector.getProvider()).resolves.toBe(latest);
  });
});

describe('isProvidedByEnvironment', () => {
  it('is true for found wallets and eip6963: or injected: ids, false otherwise', () => {
    const { registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const walletIds = [
      'eip6963:io.rabby',
      'eip6963:x.y',
      'injected:okx',
      'wc:metamask',
      'wc:unknown',
    ];

    expect(
      Object.fromEntries(walletIds.map(id => [id, registry.isProvidedByEnvironment(id)]))
    ).toEqual({
      'eip6963:io.rabby': true,
      'eip6963:x.y': true,
      'injected:okx': true,
      'wc:metamask': false,
      'wc:unknown': false,
    });
  });
});

describe('subscribe', () => {
  it('calls a new subscriber at once with the current options', () => {
    const { registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const listener = vi.fn<(options: WalletOption[]) => void>();

    registry.subscribe(listener);

    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(registry.options());
  });

  it('calls every subscriber again when discovery changes the options', () => {
    const { discovery, registry } = setup();
    const first = vi.fn<(options: WalletOption[]) => void>();
    const second = vi.fn<(options: WalletOption[]) => void>();
    registry.subscribe(first);
    registry.subscribe(second);

    discovery.emit([announced('io.rabby', 'Rabby')]);

    for (const listener of [first, second]) {
      expect(listener).toHaveBeenCalledTimes(2);
      expect(listener.mock.lastCall?.[0].map(option => option.id)).toContain('eip6963:io.rabby');
    }
  });

  it("does not call subscribers when only a found wallet's provider changes", async () => {
    const { config, discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const old = await registry.getConnector('eip6963:io.rabby');
    const listener = vi.fn<(options: WalletOption[]) => void>();
    registry.subscribe(listener);

    discovery.emit([announced('io.rabby', 'Rabby', fakeProvider())]);
    await replacementFor(config, old);

    expect(listener).toHaveBeenCalledOnce();
  });
});

describe('connectors', () => {
  it('creates a connector for each found wallet when it becomes listed', async () => {
    const rabby = announced('io.rabby', 'Rabby');
    const { config, discovery } = setup({ found: [rabby] });
    await vi.waitFor(() => expect(connectorIds(config)).toEqual(['eip6963:io.rabby']));

    discovery.emit([rabby, injectedWallet('injected:okx', 'OKX Wallet')]);

    await vi.waitFor(() =>
      expect(connectorIds(config)).toEqual(['eip6963:io.rabby', 'injected:okx'])
    );
  });

  it('creates no connector for a static definition when it is listed', async () => {
    const popup = withMockConnector(POPUP);
    const { config } = setup({ definitions: [popup], found: [announced('io.rabby', 'Rabby')] });

    await vi.waitFor(() => expect(connectorIds(config)).toEqual(['eip6963:io.rabby']));
    expect(popup.loadConnector).not.toHaveBeenCalled();
  });

  it('records a connection when a listed found wallet connects itself', async () => {
    const { provider, accountsChangedListener } = respondingProvider();
    const { config } = setup({ found: [announced('io.rabby', 'Rabby', provider)] });
    const accountsChanged = await accountsChangedListener();

    accountsChanged([ADDRESS]);

    await vi.waitFor(() => expect(config.state.connections.size).toBe(1));
    const [connection] = config.state.connections.values();
    expect(connection?.connector.id).toBe('eip6963:io.rabby');
    expect(connection?.accounts).toEqual([ADDRESS]);
    expect(connection?.chainId).toBe(mainnet.id);
  });

  it("evicts a found wallet's connector when it stops being listed", async () => {
    const { config, discovery } = setup({ found: [announced('io.rabby', 'Rabby')] });
    await vi.waitFor(() => expect(connectorIds(config)).toEqual(['eip6963:io.rabby']));

    discovery.emit([]);

    await vi.waitFor(() => expect(config.connectors).toEqual([]));
    expect(warn).toHaveBeenCalledWith('[wallet] connector-evicted', {
      walletId: 'eip6963:io.rabby',
    });
  });

  it("replaces a listed found wallet's connector and connection when its provider changes", async () => {
    const latest = fakeProvider();
    const { config, discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const old = await registry.getConnector('eip6963:io.rabby');
    selfConnect(old);

    discovery.emit([announced('io.rabby', 'Rabby', latest)]);
    const connector = await replacementFor(config, old);

    expect(connector.id).toBe('eip6963:io.rabby');
    await expect(connector.getProvider()).resolves.toBe(latest);
    expect(config.state.connections.size).toBe(0);
  });

  it("adds a found wallet's new connector only after its old one is removed", async () => {
    const { config, discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const old = await registry.getConnector('eip6963:io.rabby');
    const states: string[][] = [];
    config._internal.connectors.subscribe(connectors => {
      states.push(connectors.map(({ uid }) => uid));
    });

    discovery.emit([announced('io.rabby', 'Rabby', fakeProvider())]);
    const connector = await replacementFor(config, old);

    expect(states).toEqual([[], [connector.uid]]);
  });

  it('creates no connector for a found wallet that stops being listed as its provider changes', async () => {
    const { config, discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    await registry.getConnector('eip6963:io.rabby');
    const setUp = vi.spyOn(config._internal.connectors, 'setup');

    discovery.emit([announced('io.rabby', 'Rabby', fakeProvider())]);
    discovery.emit([]);
    await vi.waitFor(() => expect(config.connectors).toEqual([]));
    await nextTask();

    expect(config.connectors).toEqual([]);
    expect(setUp).not.toHaveBeenCalled();
  });

  it("records a self-connect through a found wallet's new provider but not its old one", async () => {
    const old = respondingProvider();
    const latest = respondingProvider();
    const { config, discovery, registry } = setup({
      found: [announced('io.rabby', 'Rabby', old.provider)],
    });
    const oldConnector = await registry.getConnector('eip6963:io.rabby');
    const oldAccountsChanged = await old.accountsChangedListener();

    discovery.emit([announced('io.rabby', 'Rabby', latest.provider)]);
    const connector = await replacementFor(config, oldConnector);
    const accountsChanged = await latest.accountsChangedListener();

    oldAccountsChanged([ADDRESS]);
    await nextTask();
    expect(config.state.connections.size).toBe(0);

    accountsChanged([ADDRESS]);
    await vi.waitFor(() => expect(config.state.connections.size).toBe(1));
    expect(config.state.connections.get(connector.uid)?.connector).toBe(connector);
  });

  it('never evicts a static definition hidden by the rdns collapse and listed again', async () => {
    const metamask = withMockConnector(METAMASK);
    const { config, discovery, registry } = setup({ definitions: [metamask] });
    const connector = await registry.getConnector('wc:metamask');

    discovery.emit([announced('io.metamask', 'MetaMask')]);
    await vi.waitFor(() =>
      expect(connectorIds(config)).toEqual(['wc:metamask', 'eip6963:io.metamask'])
    );
    discovery.emit([]);
    await vi.waitFor(() => expect(connectorIds(config)).toEqual(['wc:metamask']));

    expect(await registry.getConnector('wc:metamask')).toBe(connector);
    expect(metamask.loadConnector).toHaveBeenCalledOnce();
    expect(warn).not.toHaveBeenCalledWith('[wallet] connector-evicted', {
      walletId: 'wc:metamask',
    });
  });

  it("logs a found wallet's failed connector creation without throwing out of discovery", async () => {
    const { config, discovery } = setup();
    const error = new Error('setup failed');
    vi.spyOn(config._internal.connectors, 'setup').mockImplementationOnce(() => {
      throw error;
    });

    expect(() => discovery.emit([announced('io.rabby', 'Rabby')])).not.toThrow();

    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    expect(warn.mock.calls).toEqual([
      ['[wallet] connector-create-failed', { walletId: 'eip6963:io.rabby', error }],
      ['[wallet] connector-evicted', { walletId: 'eip6963:io.rabby' }],
    ]);
    expect(config.connectors).toEqual([]);
  });
});

describe('getConnector', () => {
  it("creates a static definition's connector on first use and shares it after", async () => {
    const popup = withMockConnector(POPUP);
    const { config, registry } = setup({ definitions: [popup] });

    const [first, second] = await Promise.all([
      registry.getConnector('popup'),
      registry.getConnector('popup'),
    ]);
    const later = await registry.getConnector('popup');

    expect(second).toBe(first);
    expect(later).toBe(first);
    expect(first.id).toBe('popup');
    expect(popup.loadConnector).toHaveBeenCalledOnce();
    expect(config.connectors).toEqual([first]);
  });

  it('creates a connector for a static definition hidden by the rdns collapse', async () => {
    const metamask = withMockConnector(METAMASK);
    const { registry } = setup({
      definitions: [metamask],
      found: [announced('io.metamask', 'MetaMask')],
    });

    const connector = await registry.getConnector('wc:metamask');

    expect(connector.id).toBe('wc:metamask');
  });

  it("returns a found wallet's connector created when it was listed", async () => {
    const { config, discovery, registry } = setup();
    const setUp = vi.spyOn(config._internal.connectors, 'setup');
    discovery.emit([announced('io.rabby', 'Rabby')]);
    await vi.waitFor(() => expect(config.connectors).toHaveLength(1));

    const connector = await registry.getConnector('eip6963:io.rabby');

    expect(connector).toBe(config.connectors[0]);
    expect(connector.id).toBe('eip6963:io.rabby');
    expect(setUp).toHaveBeenCalledOnce();
  });

  it("returns a found wallet's connector for its current provider after the provider changes", async () => {
    const latest = fakeProvider();
    const { config, discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const old = await registry.getConnector('eip6963:io.rabby');

    discovery.emit([announced('io.rabby', 'Rabby', latest)]);
    const connector = await registry.getConnector('eip6963:io.rabby');

    expect(connector).not.toBe(old);
    await expect(connector.getProvider()).resolves.toBe(latest);
    await vi.waitFor(() => expect(config.connectors).toEqual([connector]));
  });

  it.each(['wc:unknown', 'eip6963:io.zerion'])(
    'rejects for %s, which is unknown',
    async walletId => {
      const { config, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });

      await expect(registry.getConnector(walletId)).rejects.toThrow(walletId);
      expect(connectorIds(config)).not.toContain(walletId);
    }
  );
});

describe('behaviour', () => {
  it.each([
    { name: 'desktop', platform: DESKTOP, behaviour: METAMASK.platforms.desktop },
    { name: 'iOS', platform: IOS, behaviour: METAMASK.platforms.mobile },
    { name: 'Android', platform: ANDROID, behaviour: METAMASK.platforms.mobile },
  ])("returns a static definition's behaviour on $name", ({ platform, behaviour }) => {
    const { registry } = setup({ platform });

    expect(registry.behaviour('wc:metamask')).toEqual(behaviour);
  });

  it('returns the behaviour of a static definition hidden by the rdns collapse', () => {
    const { registry } = setup({ found: [announced('io.metamask', 'MetaMask')] });

    expect(registry.behaviour('wc:metamask')).toEqual(METAMASK.platforms.desktop);
  });

  it.each([
    { name: 'desktop', platform: DESKTOP },
    { name: 'mobile', platform: IOS },
  ])('returns external for a found wallet on $name', ({ platform }) => {
    const { registry } = setup({ platform, found: [announced('io.rabby', 'Rabby')] });

    expect(registry.behaviour('eip6963:io.rabby')).toEqual({ connect: 'external' });
  });

  it.each(['wc:unknown', 'eip6963:io.zerion'])('returns undefined for %s, which is unknown', id => {
    const { registry } = setup({ found: [announced('io.rabby', 'Rabby')] });

    expect(registry.behaviour(id)).toBeUndefined();
  });
});

describe('dropConnection', () => {
  it("removes a popup wallet's connection, keeping its connector and the other connections", async () => {
    const popup = withMockConnector(POPUP);
    const generic = withMockConnector(GENERIC);
    const { config, registry } = setup({ definitions: [popup, generic] });
    const connector = await registry.getConnector('popup');
    const other = await registry.getConnector('wc:generic');
    selfConnect(other);
    selfConnect(connector);

    await registry.dropConnection('popup');

    expect([...config.state.connections.keys()]).toEqual([other.uid]);
    expect(config.connectors).toEqual([connector, other]);
    expect(await registry.getConnector('popup')).toBe(connector);
    expect(popup.loadConnector).toHaveBeenCalledOnce();
    expect(storage.clearKeyValue).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("removes a found wallet's connection without evicting its connector", async () => {
    const { config, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const connector = await registry.getConnector('eip6963:io.rabby');
    selfConnect(connector);

    await registry.dropConnection('eip6963:io.rabby');

    expect(config.state.connections.size).toBe(0);
    expect(config.connectors).toEqual([connector]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('lets the wallet connect itself again after its connection is dropped', async () => {
    const { config, registry } = setup({ definitions: [withMockConnector(POPUP)] });
    const connector = await registry.getConnector('popup');
    selfConnect(connector);

    await registry.dropConnection('popup');
    selfConnect(connector, [SECOND]);

    expect(config.state.connections.get(connector.uid)?.accounts).toEqual([SECOND]);
  });

  it("evicts a WalletConnect wallet's connector and clears its storage", async () => {
    localStorage.setItem('wagmi.wc:generic.wc:generic.requestedChains', '[1]');
    const generic = withMockConnector(GENERIC);
    const { config, registry } = setup({ definitions: [generic] });
    const connector = await registry.getConnector('wc:generic');
    selfConnect(connector);

    await registry.dropConnection('wc:generic');

    expect(config.state.connections.size).toBe(0);
    expect(config.connectors).toEqual([]);
    expect(localStorageKeys()).toEqual([]);
    expect(storage.clearKeyValue).toHaveBeenCalledExactlyOnceWith('wc:generic');
    expect(await registry.getConnector('wc:generic')).not.toBe(connector);
    expect(generic.loadConnector).toHaveBeenCalledTimes(2);
  });

  it.each(['popup', 'wc:generic', 'wc:unknown'])(
    'does nothing for %s, which has no connector, and creates none',
    async walletId => {
      localStorage.setItem(`wagmi.${walletId}.key`, '1');
      const popup = withMockConnector(POPUP);
      const generic = withMockConnector(GENERIC);
      const { config, registry } = setup({ definitions: [popup, generic] });

      await registry.dropConnection(walletId);

      expect(config.connectors).toEqual([]);
      expect(popup.loadConnector).not.toHaveBeenCalled();
      expect(generic.loadConnector).not.toHaveBeenCalled();
      expect(localStorageKeys()).toEqual([`wagmi.${walletId}.key`]);
      expect(storage.clearKeyValue).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it('never throws, even when clearing storage rejects', async () => {
    storage.clearKeyValue.mockRejectedValueOnce(new Error('clear failed'));
    const { config, registry } = setup({ definitions: [withMockConnector(GENERIC)] });
    selfConnect(await registry.getConnector('wc:generic'));

    await expect(registry.dropConnection('wc:generic')).resolves.toBeUndefined();

    expect(config.state.connections.size).toBe(0);
    expect(config.connectors).toEqual([]);
  });
});

describe('evictConnector', () => {
  it("removes a WalletConnect wallet's connector and clears its storage", async () => {
    localStorage.setItem('wagmi.wc:generic.wc:generic.requestedChains', '[1]');
    const { config, registry } = setup({ definitions: [withMockConnector(GENERIC)] });
    await registry.getConnector('wc:generic');

    await registry.evictConnector('wc:generic');

    expect(config.connectors).toEqual([]);
    expect(localStorageKeys()).toEqual([]);
    expect(storage.clearKeyValue).toHaveBeenCalledExactlyOnceWith('wc:generic');
  });

  it.each(['popup', 'eip6963:io.rabby', 'wc:unknown'])(
    'evicts %s without clearing its storage',
    async walletId => {
      localStorage.setItem(`wagmi.${walletId}.key`, '1');
      const { registry } = setup({
        definitions: [withMockConnector(POPUP)],
        found: [announced('io.rabby', 'Rabby')],
      });

      await registry.evictConnector(walletId);

      expect(localStorageKeys()).toEqual([`wagmi.${walletId}.key`]);
      expect(storage.clearKeyValue).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith('[wallet] connector-evicted', { walletId });
    }
  );
});
