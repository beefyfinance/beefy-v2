// @vitest-environment happy-dom

import type { Config } from '@wagmi/core';
import { createConfig } from '@wagmi/core';
import type { Window as HappyDOMWindow } from 'happy-dom';
import type { EIP1193Provider } from 'viem';
import { http } from 'viem';
import { mainnet } from 'viem/chains';
import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import baseAccountIcon from '../../../../../images/wallets/base-account.svg';
import coinbaseWalletIcon from '../../../../../images/wallets/coinbase-wallet.svg';
import type { DiscoveredWallet } from '../discovery/discovery-types.ts';
import type { Platform } from '../platform.ts';
import type { Registry } from '../registry.ts';
import { createRegistry } from '../registry.ts';
import type { WalletDefinition, WalletEntry } from '../registry-types.ts';
import type * as SessionCheckModule from '../session-check.ts';
import { WALLET_DEFINITIONS } from './index.ts';

type CreatePopupSdk = (parameters: unknown) => { getProvider: () => unknown };

type ExpectedWallet = {
  id: string;
  name: string;
  icon: string;
  rdns: string;
  createSdk: Mock<CreatePopupSdk>;
  otherCreateSdk: Mock<CreatePopupSdk>;
  sdkParameters: Record<string, unknown>;
  hasSession: Mock<() => Promise<boolean>>;
  found: Omit<DiscoveredWallet, 'provider'>;
};

type PlatformCase = {
  label: string;
  platform: Platform;
};

const sdk = vi.hoisted(() => {
  const imported = vi.fn<(name: string) => void>();
  const createCoinbaseWalletSDK = vi.fn<CreatePopupSdk>();
  const createBaseAccountSDK = vi.fn<CreatePopupSdk>();
  return {
    imported,
    createCoinbaseWalletSDK,
    createBaseAccountSDK,
    coinbaseWalletModule: () => {
      imported('@coinbase/wallet-sdk');
      return { createCoinbaseWalletSDK };
    },
    baseAccountModule: () => {
      imported('@base-org/account');
      return { createBaseAccountSDK };
    },
  };
});
const connectorModules = vi.hoisted(() => {
  const imported = vi.fn<(name: string) => void>();
  const factory = (name: string, importOriginal: () => Promise<unknown>) => {
    imported(name);
    return importOriginal();
  };
  return { imported, factory };
});
const sessions = vi.hoisted(() => ({
  hasCoinbaseWalletSession: vi.fn<() => Promise<boolean>>(),
  hasBaseAccountSession: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('@coinbase/wallet-sdk', () => sdk.coinbaseWalletModule());

vi.mock('@base-org/account', () => sdk.baseAccountModule());

vi.mock('@wagmi/connectors/coinbaseWallet', importOriginal =>
  connectorModules.factory('@wagmi/connectors/coinbaseWallet', importOriginal)
);

vi.mock('@wagmi/connectors/baseAccount', importOriginal =>
  connectorModules.factory('@wagmi/connectors/baseAccount', importOriginal)
);

vi.mock('../session-check.ts', async importOriginal => ({
  ...(await importOriginal<typeof SessionCheckModule>()),
  hasCoinbaseWalletSession: sessions.hasCoinbaseWalletSession,
  hasBaseAccountSession: sessions.hasBaseAccountSession,
}));

const ORIGIN = 'https://app.example.com';
const FOUND_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;

const DESKTOP: Platform = { mobile: false, os: 'other' };

const PLATFORMS: PlatformCase[] = [
  { label: 'desktop', platform: DESKTOP },
  { label: 'iOS', platform: { mobile: true, os: 'ios' } },
  { label: 'Android', platform: { mobile: true, os: 'android' } },
];

const WALLETS: ExpectedWallet[] = [
  {
    id: 'coinbaseWallet',
    name: 'Coinbase Wallet',
    icon: coinbaseWalletIcon,
    rdns: 'com.coinbase.wallet',
    createSdk: sdk.createCoinbaseWalletSDK,
    otherCreateSdk: sdk.createBaseAccountSDK,
    sdkParameters: {
      appName: 'Beefy',
      appLogoUrl: `${ORIGIN}/beefy-icon.png`,
      appChainIds: [mainnet.id],
      preference: { options: 'all' },
    },
    hasSession: sessions.hasCoinbaseWalletSession,
    found: {
      id: 'injected:coinbase',
      name: 'Coinbase Wallet',
      icon: FOUND_ICON,
      rdns: 'com.coinbase.wallet',
      source: 'injected',
    },
  },
  {
    id: 'baseAccount',
    name: 'Base Account',
    icon: baseAccountIcon,
    rdns: 'app.base.account',
    createSdk: sdk.createBaseAccountSDK,
    otherCreateSdk: sdk.createCoinbaseWalletSDK,
    sdkParameters: {
      appName: 'Beefy',
      appLogoUrl: `${ORIGIN}/beefy-icon.png`,
      appChainIds: [mainnet.id],
      preference: { telemetry: false, options: 'all' },
    },
    hasSession: sessions.hasBaseAccountSession,
    found: {
      id: 'eip6963:app.base.account',
      name: 'Base Account',
      icon: FOUND_ICON,
      rdns: 'app.base.account',
      source: 'eip6963',
    },
  },
];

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

function registryFor(
  platform: Platform,
  {
    definitions = WALLET_DEFINITIONS,
    create = createRegistry,
    found = [],
  }: {
    definitions?: readonly WalletDefinition[];
    create?: typeof createRegistry;
    found?: Omit<DiscoveredWallet, 'provider'>[];
  } = {}
): Registry {
  const wallets = found.map(wallet => ({
    ...wallet,
    provider: fakeProvider() as unknown as EIP1193Provider,
  }));
  return create({
    definitions,
    discovery: { subscribe: listener => listener(wallets) },
    platform,
    config: testConfig(),
  });
}

function walletFor(registry: Registry, walletId: string): WalletEntry {
  const wallet = registry.getWallet(walletId);
  expect(wallet).toBeDefined();
  return wallet!;
}

beforeEach(() => {
  (window as unknown as HappyDOMWindow).happyDOM.setURL(`${ORIGIN}/vault/x`);
  sdk.createCoinbaseWalletSDK.mockReset().mockImplementation(() => ({ getProvider: fakeProvider }));
  sdk.createBaseAccountSDK.mockReset().mockImplementation(() => ({ getProvider: fakeProvider }));
  sessions.hasCoinbaseWalletSession.mockReset().mockResolvedValue(false);
  sessions.hasBaseAccountSession.mockReset().mockResolvedValue(false);
});

describe.each(WALLETS)('$id', wallet => {
  it.each(PLATFORMS)(
    'is listed on $label as a popup wallet without install links',
    ({ platform }) => {
      const option = registryFor(platform)
        .options()
        .find(({ id }) => id === wallet.id);

      expect(option).toEqual({
        id: wallet.id,
        name: wallet.name,
        icon: wallet.icon,
        connect: 'popup',
        installed: false,
        install: [],
        providedByEnvironment: false,
      });
    }
  );

  it.each(PLATFORMS)('connects by popup on $label, with no links', ({ platform }) => {
    expect(registryFor(platform).behaviour(wallet.id)).toEqual({ connect: 'popup' });
  });

  it('has its rdns', () => {
    expect(walletFor(registryFor(DESKTOP), wallet.id).rdns).toBe(wallet.rdns);
  });

  it.each(PLATFORMS)('is hidden on $label by a found wallet with the same rdns', ({ platform }) => {
    const listedIds = (found: Omit<DiscoveredWallet, 'provider'>[]) =>
      registryFor(platform, { found })
        .options()
        .map(({ id }) => id);

    expect(listedIds([])).toContain(wallet.id);
    expect(listedIds([wallet.found])).toContain(wallet.found.id);
    expect(listedIds([wallet.found])).not.toContain(wallet.id);
  });

  it('constructs its SDK on the first provider request, with exactly its parameters and the configured chains', async () => {
    const registry = registryFor(DESKTOP);
    walletFor(registry, wallet.id);
    const connector = await registry.getConnector(wallet.id);

    expect(wallet.createSdk).not.toHaveBeenCalled();

    await connector.getProvider();

    expect(wallet.createSdk).toHaveBeenCalledExactlyOnceWith(wallet.sdkParameters);
    expect(wallet.otherCreateSdk).not.toHaveBeenCalled();
  });

  it('checks its own stored session', async () => {
    wallet.hasSession.mockResolvedValueOnce(true);
    const { hasStoredSession } = walletFor(registryFor(DESKTOP), wallet.id);

    expect(hasStoredSession).toBeDefined();
    expect(await hasStoredSession?.()).toBe(true);
    expect(wallet.hasSession).toHaveBeenCalledExactlyOnceWith();
  });
});

describe('loading', () => {
  it('imports no popup connector module or SDK until a popup wallet loads its connector, and creating the connector constructs no SDK', async () => {
    vi.resetModules();
    vi.doMock('@coinbase/wallet-sdk', () => sdk.coinbaseWalletModule());
    vi.doMock('@base-org/account', () => sdk.baseAccountModule());
    vi.doMock('@wagmi/connectors/coinbaseWallet', importOriginal =>
      connectorModules.factory('@wagmi/connectors/coinbaseWallet', importOriginal)
    );
    vi.doMock('@wagmi/connectors/baseAccount', importOriginal =>
      connectorModules.factory('@wagmi/connectors/baseAccount', importOriginal)
    );
    sdk.imported.mockClear();
    connectorModules.imported.mockClear();
    const { WALLET_DEFINITIONS: definitions } = await import('./index.ts');
    const { createRegistry: create } = await import('../registry.ts');

    for (const { platform } of PLATFORMS) {
      const registry = registryFor(platform, { definitions, create });
      registry.options();
      for (const { id } of definitions) {
        registry.getWallet(id);
        registry.behaviour(id);
      }
    }

    expect(connectorModules.imported).not.toHaveBeenCalled();
    expect(sdk.imported).not.toHaveBeenCalled();

    const registry = registryFor(DESKTOP, { definitions, create });
    for (const { id } of WALLETS) {
      walletFor(registry, id);
    }
    const connectors = await Promise.all(WALLETS.map(({ id }) => registry.getConnector(id)));

    expect(connectors.map(({ id }) => id)).toEqual(WALLETS.map(({ id }) => id));
    expect(connectorModules.imported).toHaveBeenCalledTimes(2);
    expect(connectorModules.imported).toHaveBeenCalledWith('@wagmi/connectors/coinbaseWallet');
    expect(connectorModules.imported).toHaveBeenCalledWith('@wagmi/connectors/baseAccount');
    expect(sdk.imported).toHaveBeenCalledTimes(2);
    expect(sdk.imported).toHaveBeenCalledWith('@coinbase/wallet-sdk');
    expect(sdk.imported).toHaveBeenCalledWith('@base-org/account');
    expect(sdk.createCoinbaseWalletSDK).not.toHaveBeenCalled();
    expect(sdk.createBaseAccountSDK).not.toHaveBeenCalled();
  });
});
