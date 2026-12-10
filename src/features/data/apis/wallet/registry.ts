import type { Config, Connector } from '@wagmi/core';
import { injected } from '@wagmi/core';
import { isEqual } from 'lodash-es';
import type { EIP1193Provider } from 'viem';
import type { Discovery } from './discovery/discovery.ts';
import type { DiscoveredWallet } from './discovery/discovery-types.ts';
import { INJECTED_WALLET_ORDER } from './discovery/injected.ts';
import { type Platform, platformKind } from './platform.ts';
import type {
  InstallLink,
  PlatformBehaviour,
  WalletDefinition,
  WalletEntry,
  WalletOption,
} from './registry-types.ts';
import {
  createWalletConnector,
  evictConnector as evictWalletConnector,
  removeConnection,
  walletIdForUid,
} from './wagmi/connectors.ts';

type RegistryListener = (options: WalletOption[]) => void;

export type Registry = {
  options(): WalletOption[];
  getWallet(walletId: string): WalletEntry | undefined;
  isProvidedByEnvironment(walletId: string): boolean;
  subscribe(listener: RegistryListener): void;
  getConnector(walletId: string): Promise<Connector>;
  evictConnector(walletId: string): Promise<void>;
  behaviour(walletId: string): PlatformBehaviour | undefined;
  dropConnection(walletId: string): Promise<void>;
};

const ENVIRONMENT_ID_PREFIXES = ['eip6963:', 'injected:'];
const BROWSER_WALLET_ID = 'injected:browser';
const DESKTOP_STORES: readonly InstallLink['store'][] = ['chrome'];
const MOBILE_STORES: Record<'ios' | 'android', readonly InstallLink['store'][]> = {
  ios: ['app-store', 'web'],
  android: ['play-store', 'web'],
};

export function createRegistry({
  definitions,
  discovery,
  platform,
  config,
}: {
  definitions: readonly WalletDefinition[];
  discovery: Pick<Discovery, 'subscribe'>;
  platform: Platform;
  config: Config;
}): Registry {
  const listeners: RegistryListener[] = [];
  let found: DiscoveredWallet[] = [];
  let options = listOptions(definitions, found, platform);
  let listedFoundProviders = new Map<string, EIP1193Provider>();

  const getWallet = (walletId: string): WalletEntry | undefined => {
    const definition = definitions.find(({ id }) => id === walletId);
    if (definition) {
      return { ...definition, providedByEnvironment: false, installed: false };
    }
    const wallet = found.find(({ id }) => id === walletId);
    return wallet && foundWalletEntry(wallet);
  };

  const isWalletConnect = (walletId: string) =>
    getWallet(walletId)?.platforms.desktop.connect === 'qr';

  const createListedConnector = (walletId: string) => {
    const wallet = getWallet(walletId);
    if (!wallet) {
      return;
    }
    void createWalletConnector(config, wallet).catch((error: unknown) => {
      console.warn('[wallet] connector-create-failed', { walletId, error });
      return evictWalletConnector(config, walletId, { clearStorage: false });
    });
  };

  const replaceListedConnector = (walletId: string) => {
    void evictWalletConnector(config, walletId, { clearStorage: false }).then(() =>
      createListedConnector(walletId)
    );
  };

  const syncFoundConnectors = (listed: WalletOption[]) => {
    const listedIds = new Set(
      listed.filter(({ providedByEnvironment }) => providedByEnvironment).map(({ id }) => id)
    );
    const next = new Map(
      found.filter(({ id }) => listedIds.has(id)).map(({ id, provider }) => [id, provider] as const)
    );
    for (const [walletId, provider] of next) {
      const listedProvider = listedFoundProviders.get(walletId);
      if (!listedProvider) {
        createListedConnector(walletId);
      } else if (listedProvider !== provider) {
        replaceListedConnector(walletId);
      }
    }
    for (const walletId of listedFoundProviders.keys()) {
      if (!next.has(walletId)) {
        void evictWalletConnector(config, walletId, { clearStorage: false });
      }
    }
    listedFoundProviders = next;
  };

  discovery.subscribe(wallets => {
    found = wallets;
    const next = listOptions(definitions, found, platform);
    syncFoundConnectors(next);
    if (!isEqual(options, next)) {
      options = next;
      for (const listener of listeners) {
        listener(options);
      }
    }
  });

  return {
    options: () => options,
    getWallet,
    isProvidedByEnvironment(walletId) {
      return (
        found.some(({ id }) => id === walletId) ||
        ENVIRONMENT_ID_PREFIXES.some(prefix => walletId.startsWith(prefix))
      );
    },
    subscribe(listener) {
      listeners.push(listener);
      listener(options);
    },
    getConnector(walletId) {
      const wallet = getWallet(walletId);
      if (!wallet) {
        return Promise.reject(new Error(`Unknown wallet ${walletId}`));
      }
      return createWalletConnector(config, wallet);
    },
    evictConnector(walletId) {
      return evictWalletConnector(config, walletId, { clearStorage: isWalletConnect(walletId) });
    },
    behaviour(walletId) {
      return getWallet(walletId)?.platforms[platformKind(platform)];
    },
    async dropConnection(walletId) {
      const connector = config.connectors.find(({ uid }) => walletIdForUid(uid) === walletId);
      if (!connector) {
        return;
      }
      removeConnection(config, connector.uid);
      if (isWalletConnect(walletId)) {
        await evictWalletConnector(config, walletId, { clearStorage: true });
      }
    },
  };
}

function foundWalletEntry({ id, name, icon, rdns, provider }: DiscoveredWallet): WalletEntry {
  return {
    id,
    name,
    icon,
    rdns,
    loadConnector: async () => injected({ target: { id, name, provider } }),
    platforms: { desktop: { connect: 'external' }, mobile: { connect: 'external' } },
    providedByEnvironment: true,
    installed: true,
  };
}

function listOptions(
  definitions: readonly WalletDefinition[],
  found: DiscoveredWallet[],
  platform: Platform
): WalletOption[] {
  const announced = found.filter(({ source }) => source === 'eip6963');
  const older = found.filter(({ source }) => source === 'injected').sort(byMatchingOrder);
  const options = [
    ...announced.map(foundWalletOption),
    ...older.map(foundWalletOption),
    ...listedDefinitions(definitions, found).map(definition =>
      definitionOption(definition, platform)
    ),
  ];
  if (announced.length === 0) {
    return options;
  }
  return [
    ...options.filter(({ id }) => id !== BROWSER_WALLET_ID),
    ...options.filter(({ id }) => id === BROWSER_WALLET_ID),
  ];
}

function byMatchingOrder(a: DiscoveredWallet, b: DiscoveredWallet): number {
  return INJECTED_WALLET_ORDER.indexOf(a.id) - INJECTED_WALLET_ORDER.indexOf(b.id);
}

function listedDefinitions(
  definitions: readonly WalletDefinition[],
  found: DiscoveredWallet[]
): WalletDefinition[] {
  const listedRdns = new Set(found.map(({ rdns }) => rdns));
  return definitions.filter(({ rdns }) => {
    if (rdns === undefined) {
      return true;
    }
    if (listedRdns.has(rdns)) {
      return false;
    }
    listedRdns.add(rdns);
    return true;
  });
}

function foundWalletOption({ id, name, icon }: DiscoveredWallet): WalletOption {
  return {
    id,
    name,
    icon,
    connect: 'external',
    installed: true,
    install: [],
    providedByEnvironment: true,
  };
}

function definitionOption(
  { id, name, icon, platforms, group, anyWallet }: WalletDefinition,
  platform: Platform
): WalletOption {
  const behaviour = platforms[platformKind(platform)];
  const stores = platform.mobile ? MOBILE_STORES[platform.os] : DESKTOP_STORES;
  return {
    id,
    name,
    icon,
    connect: behaviour.connect,
    installed: false,
    install: (behaviour.install ?? []).filter(({ store }) => stores.includes(store)),
    providedByEnvironment: false,
    ...(group && { group }),
    ...(anyWallet && { anyWallet }),
    ...(behaviour.webLink && { webApp: true }),
  };
}
