// @vitest-environment happy-dom
import type { ConnectorEventMap } from '@wagmi/core';
import { createEmitter } from '@wagmi/core/internal';
import type { EIP1193Provider } from 'viem';
import { mainnet } from 'viem/chains';
import { describe, expect, it, vi } from 'vitest';
import type { DiscoveredWallet } from './discovery/discovery-types.ts';
import type { Platform } from './platform.ts';
import type { Registry } from './registry.ts';
import { createRegistry } from './registry.ts';
import type { InstallLink, WalletDefinition, WalletOption } from './registry-types.ts';

type DiscoveryListener = (wallets: DiscoveredWallet[]) => void;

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

function fakeProvider(): EIP1193Provider {
  return { request: vi.fn(), on: vi.fn() } as unknown as EIP1193Provider;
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
  const registry = createRegistry({ definitions, discovery, platform });
  return { discovery, registry };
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

describe('createRegistry', () => {
  it('subscribes to discovery without starting it', () => {
    const discovery = { start: vi.fn(), subscribe: vi.fn() };

    createRegistry({ definitions: DEFINITIONS, discovery, platform: DESKTOP });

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

  it('does not call subscribers when a discovery update leaves the options unchanged', () => {
    const { discovery, registry } = setup({ found: [announced('io.rabby', 'Rabby')] });
    const listener = vi.fn<(options: WalletOption[]) => void>();
    registry.subscribe(listener);

    discovery.emit([announced('io.rabby', 'Rabby')]);

    expect(listener).toHaveBeenCalledOnce();
  });
});
