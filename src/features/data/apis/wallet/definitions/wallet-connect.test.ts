// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import type { Config } from '@wagmi/core';
import { createConfig } from '@wagmi/core';
import type { EthereumProviderOptions } from '@walletconnect/ethereum-provider';
import type { Window as HappyDOMWindow } from 'happy-dom';
import type { Address } from 'viem';
import { http } from 'viem';
import { mainnet } from 'viem/chains';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import binanceIcon from '../../../../../images/wallets/binance-wallet.svg';
import bitgetIcon from '../../../../../images/wallets/bitkeep-wallet.png';
import coreIcon from '../../../../../images/wallets/core-wallet.svg';
import cryptoComIcon from '../../../../../images/wallets/crypto.png';
import fireblocksIcon from '../../../../../images/wallets/fireblocks.svg';
import metamaskIcon from '../../../../../images/wallets/metamask.svg';
import okxIcon from '../../../../../images/wallets/okx-wallet.svg';
import rabbyIcon from '../../../../../images/wallets/rabby.svg';
import safeIcon from '../../../../../images/wallets/safe-wallet.svg';
import trustIcon from '../../../../../images/wallets/trust-wallet.svg';
import walletConnectIcon from '../../../../../images/wallets/wallet-connect.svg';
import { formatAppLink } from '../app-links.ts';
import { getAppMetadata } from '../app-metadata.ts';
import type { DiscoveredWallet } from '../discovery/discovery-types.ts';
import type { Platform } from '../platform.ts';
import type { Registry } from '../registry.ts';
import { createRegistry } from '../registry.ts';
import type { InstallLink, WalletDefinition, WalletEntry } from '../registry-types.ts';
import type * as SessionCheckModule from '../session-check.ts';
import { walletKeyValueStorage } from '../wagmi/storage.ts';
import { WALLET_DEFINITIONS } from './index.ts';

type ExpectedWallet = {
  id: string;
  name: string;
  icon: string;
  rdns?: string;
  appLink?: string;
  webLink?: string;
  install: Partial<Record<InstallLink['store'], string>>;
  formattedAppLink: string;
  formattedWebLink?: string;
  group?: 'more';
  anyWallet?: true;
};

type PlatformCase = {
  label: string;
  platform: Platform;
  stores: InstallLink['store'][];
};

const sdk = vi.hoisted(() => {
  const imported = vi.fn();
  const init = vi.fn<(options: EthereumProviderOptions) => Promise<unknown>>();
  const factory = () => {
    imported();
    return { EthereumProvider: { init } };
  };
  return { imported, init, factory };
});
const connectorModule = vi.hoisted(() => {
  const imported = vi.fn();
  const factory = (importOriginal: () => Promise<unknown>) => {
    imported();
    return importOriginal();
  };
  return { imported, factory };
});
const sessions = vi.hoisted(() => ({
  hasWalletConnectSession: vi.fn<(walletId: string) => Promise<boolean>>(),
}));

vi.mock('@walletconnect/ethereum-provider', () => sdk.factory());

vi.mock('@wagmi/connectors/walletConnect', importOriginal =>
  connectorModule.factory(importOriginal)
);

vi.mock('../session-check.ts', async importOriginal => ({
  ...(await importOriginal<typeof SessionCheckModule>()),
  hasWalletConnectSession: sessions.hasWalletConnectSession,
}));

const PROJECT_ID = 'af38b343e1be64b27c3e4a272cb453b9';
const ORIGIN = 'https://app.example.com';
const ADDRESS: Address = '0x1111111111111111111111111111111111111111';
const URI = 'wc:7f6e@2?relay-protocol=irn&symKey=587d';
const ENCODED_URI = 'wc%3A7f6e%402%3Frelay-protocol%3Dirn%26symKey%3D587d';

const DESKTOP: Platform = { mobile: false, os: 'other' };
const IOS: Platform = { mobile: true, os: 'ios' };
const ANDROID: Platform = { mobile: true, os: 'android' };

const PLATFORMS: PlatformCase[] = [
  { label: 'desktop', platform: DESKTOP, stores: ['chrome'] },
  { label: 'iOS', platform: IOS, stores: ['app-store', 'web'] },
  { label: 'Android', platform: ANDROID, stores: ['play-store', 'web'] },
];

const WALLETS: ExpectedWallet[] = [
  {
    id: 'wc:generic',
    name: 'WalletConnect',
    icon: walletConnectIcon,
    install: {},
    formattedAppLink: URI,
    anyWallet: true,
  },
  {
    id: 'wc:metamask',
    name: 'MetaMask',
    group: 'more',
    icon: metamaskIcon,
    rdns: 'io.metamask',
    appLink: 'metamask://',
    install: {
      chrome: 'https://chrome.google.com/webstore/detail/metamask/nkbihfbeogaeaoehlefnkodbefgpgknn',
      'app-store': 'https://apps.apple.com/us/app/metamask/id1438144202',
      'play-store': 'https://play.google.com/store/apps/details?id=io.metamask',
    },
    formattedAppLink: `metamask://wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:trust',
    name: 'Trust Wallet',
    group: 'more',
    icon: trustIcon,
    rdns: 'com.trustwallet.app',
    appLink: 'trust://',
    install: {
      chrome:
        'https://chrome.google.com/webstore/detail/trust-wallet/egjidjbpglichdcondbcbdnbeeppgdph',
      'app-store': 'https://apps.apple.com/app/apple-store/id1288339409',
      'play-store': 'https://play.google.com/store/apps/details?id=com.wallet.crypto.trustapp',
    },
    formattedAppLink: `trust://wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:cdc',
    name: 'Crypto.com Onchain',
    group: 'more',
    icon: cryptoComIcon,
    rdns: 'com.crypto.wallet',
    appLink: 'dfw://',
    install: {
      chrome:
        'https://chromewebstore.google.com/detail/cryptocom-wallet-extensio/hifafgmccdpekplomjjkcfgodnhcellj',
      'app-store': 'https://apps.apple.com/US/app/id1512048310?mt=8',
      'play-store': 'https://play.google.com/store/apps/details?id=com.defi.wallet',
    },
    formattedAppLink: `dfw://wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:okx',
    name: 'OKX Wallet',
    group: 'more',
    icon: okxIcon,
    rdns: 'com.okex.wallet',
    appLink: 'okex://main',
    install: {
      chrome:
        'https://chrome.google.com/webstore/detail/okx-wallet/mcohilncbfahbmgdjkbpemcciiolgcge',
      'app-store': 'https://apps.apple.com/us/app/okx-buy-bitcoin-eth-crypto/id1327268470',
      'play-store': 'https://play.google.com/store/apps/details?id=com.okinc.okex.gp',
    },
    formattedAppLink: `okex://main/wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:binance',
    name: 'Binance Wallet',
    group: 'more',
    icon: binanceIcon,
    rdns: 'com.binance.wallet',
    appLink: 'bnc://app.binance.com/cedefi/',
    install: {
      chrome:
        'https://chromewebstore.google.com/detail/binance-wallet/cadiboklkpojfamcoggejbbdjcoiljjk',
      web: 'https://www.binance.com/en/download',
    },
    formattedAppLink: `bnc://app.binance.com/cedefi/wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:bitget',
    name: 'Bitget Wallet',
    group: 'more',
    icon: bitgetIcon,
    rdns: 'com.bitget.web3',
    appLink: 'bitkeep://',
    install: {
      chrome:
        'https://chrome.google.com/webstore/detail/bitkeep-crypto-nft-wallet/jiidiaalihmmhddjgbnbgdfflelocpak',
      web: 'https://web3.bitget.com/en/wallet-download?type=0',
    },
    formattedAppLink: `bitkeep://wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:rabby',
    name: 'Rabby',
    group: 'more',
    icon: rabbyIcon,
    rdns: 'io.rabby',
    appLink: 'rabby://',
    install: {
      chrome:
        'https://chrome.google.com/webstore/detail/rabby-wallet/acmacodkjbdgmoleebolmdjonilkdbch',
      'app-store': 'https://apps.apple.com/us/app/rabby-wallet-crypto-evm/id6474381673',
      'play-store': 'https://play.google.com/store/apps/details?id=com.debank.rabbymobile',
    },
    formattedAppLink: `rabby://wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:core',
    name: 'Core',
    group: 'more',
    icon: coreIcon,
    rdns: 'app.core.extension',
    appLink: 'core://',
    install: {
      chrome:
        'https://chrome.google.com/webstore/detail/core-crypto-wallet-nft-ex/agoakfejjabomempkjlepdflaleeobhb',
      'app-store': 'https://apps.apple.com/us/app/core-crypto-wallet-nfts/id6443685999',
      'play-store': 'https://play.google.com/store/apps/details?id=com.avaxwallet&hl=en_US&gl=US',
    },
    formattedAppLink: `core://wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:safe',
    name: 'Safe{Wallet}',
    group: 'more',
    icon: safeIcon,
    appLink: 'safe://',
    webLink: 'https://app.safe.global/',
    install: {
      'app-store': 'https://apps.apple.com/app/id6748754793',
      'play-store': 'https://play.google.com/store/apps/details?id=global.safe.mobileapp',
    },
    formattedAppLink: `safe://wc?uri=${ENCODED_URI}`,
    formattedWebLink: `https://app.safe.global/wc?uri=${ENCODED_URI}`,
  },
  {
    id: 'wc:fireblocks',
    name: 'Fireblocks',
    group: 'more',
    icon: fireblocksIcon,
    appLink: 'fireblocks-wc://',
    webLink: 'https://console.fireblocks.io/v2/',
    install: {
      'app-store': 'https://apps.apple.com/us/app/fireblocks/id1439296596',
      'play-store': 'https://play.google.com/store/apps/details?id=com.fireblocks.client&gl=IL',
    },
    formattedAppLink: `fireblocks-wc://wc?uri=${ENCODED_URI}`,
    formattedWebLink: `https://console.fireblocks.io/v2/wc?uri=${ENCODED_URI}`,
  },
];

const noDiscovery = {
  subscribe(listener: (wallets: DiscoveredWallet[]) => void) {
    listener([]);
  },
};

function testConfig(): Config {
  return createConfig({
    chains: [mainnet],
    transports: { [mainnet.id]: http() },
    connectors: [],
    multiInjectedProviderDiscovery: false,
    storage: null,
  });
}

function registryFor(
  platform: Platform,
  definitions: readonly WalletDefinition[] = WALLET_DEFINITIONS,
  create: typeof createRegistry = createRegistry
): Registry {
  return create({ definitions, discovery: noDiscovery, platform, config: testConfig() });
}

function walletFor(registry: Registry, walletId: string): WalletEntry {
  const wallet = registry.getWallet(walletId);
  expect(wallet).toBeDefined();
  return wallet!;
}

async function connectorFor(walletId: string) {
  const registry = registryFor(DESKTOP);
  walletFor(registry, walletId);
  return registry.getConnector(walletId);
}

function expectedInstall({ install }: ExpectedWallet, stores: InstallLink['store'][]) {
  return stores.flatMap(store => {
    const url = install[store];
    return url ? [{ store, url }] : [];
  });
}

function fakeProvider() {
  return {
    events: { setMaxListeners: vi.fn() },
    on: vi.fn(),
    removeListener: vi.fn(),
    connect: vi.fn(async () => undefined),
    enable: vi.fn(async () => [ADDRESS]),
    accounts: [ADDRESS],
    chainId: mainnet.id,
    session: undefined,
  };
}

function wagmiKeys() {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    .filter(key => key?.startsWith('wagmi.'))
    .sort();
}

beforeEach(() => {
  (window as unknown as HappyDOMWindow).happyDOM.setURL(`${ORIGIN}/vault/x`);
  localStorage.clear();
  sdk.init.mockReset().mockImplementation(async () => fakeProvider());
  sessions.hasWalletConnectSession.mockReset();
});

describe('install links', () => {
  it.each(PLATFORMS)('gives every wallet at most one install link on $label', ({ platform }) => {
    const options = registryFor(platform).options();

    expect(options.filter(({ install }) => install.length > 1)).toEqual([]);
  });
});

describe.each(WALLETS)('$id', wallet => {
  it.each(PLATFORMS)(
    'is listed on $label with its connect mode and install links',
    ({ platform, stores }) => {
      const option = registryFor(platform)
        .options()
        .find(({ id }) => id === wallet.id);

      expect(option).toEqual({
        id: wallet.id,
        name: wallet.name,
        icon: wallet.icon,
        connect: platform.mobile ? 'app-link' : 'qr',
        installed: false,
        install: expectedInstall(wallet, stores),
        providedByEnvironment: false,
        ...(wallet.group && { group: wallet.group }),
        ...(wallet.anyWallet && { anyWallet: true }),
        ...(wallet.webLink && !platform.mobile && { webApp: true }),
      });
    }
  );

  it('has its rdns', () => {
    expect(walletFor(registryFor(DESKTOP), wallet.id).rdns).toBe(wallet.rdns);
  });

  it('connects by QR on desktop, with its web link', () => {
    const behaviour = registryFor(DESKTOP).behaviour(wallet.id);

    expect(behaviour?.connect).toBe('qr');
    expect(behaviour?.webLink).toBe(wallet.webLink);
    expect(behaviour?.appLink).toBeUndefined();
  });

  it.each([IOS, ANDROID])('connects by app link on mobile ($os)', platform => {
    const behaviour = registryFor(platform).behaviour(wallet.id);

    expect(behaviour?.connect).toBe('app-link');
    expect(behaviour?.appLink).toBe(wallet.appLink);
    expect(behaviour?.webLink).toBeUndefined();
  });

  it('formats its app link and web link for a WalletConnect URI', () => {
    const mobile = registryFor(IOS).behaviour(wallet.id);
    const desktop = registryFor(DESKTOP).behaviour(wallet.id);

    expect(mobile).toBeDefined();
    expect(formatAppLink(mobile?.appLink, URI)).toBe(wallet.formattedAppLink);
    expect(desktop?.webLink && formatAppLink(desktop.webLink, URI)).toBe(wallet.formattedWebLink);
  });

  it('initialises WalletConnect with its own storage prefix and key-value storage, no QR modal and the app metadata', async () => {
    const connector = await connectorFor(wallet.id);

    await connector.getProvider();

    expect(sdk.init).toHaveBeenCalledTimes(1);
    const [options] = sdk.init.mock.calls[0];
    expect(options).toEqual(
      expect.objectContaining({
        projectId: PROJECT_ID,
        customStoragePrefix: wallet.id,
        showQrModal: false,
        metadata: {
          name: 'Beefy',
          description: getAppMetadata().description,
          url: ORIGIN,
          icons: [`${ORIGIN}/beefy-icon.png`],
        },
      })
    );
    await options.storage?.setItem('probe', wallet.id);
    expect(await walletKeyValueStorage(wallet.id).getItem('probe')).toBe(wallet.id);
    expect(await walletKeyValueStorage('test:other').getItem('probe')).toBeUndefined();
  });

  it('stores its requested chains under its own wagmi key', async () => {
    const connector = await connectorFor(wallet.id);

    await connector.connect();

    const key = `wagmi.${wallet.id}.${wallet.id}.requestedChains`;
    expect(wagmiKeys()).toEqual([key]);
    expect(localStorage.getItem(key)).toBe(`[${mainnet.id}]`);
  });

  it('checks its own stored session', async () => {
    sessions.hasWalletConnectSession.mockResolvedValueOnce(true);
    const { hasStoredSession } = walletFor(registryFor(DESKTOP), wallet.id);

    expect(hasStoredSession).toBeDefined();
    expect(await hasStoredSession?.()).toBe(true);
    expect(sessions.hasWalletConnectSession).toHaveBeenCalledExactlyOnceWith(wallet.id);
  });
});

describe('loading', () => {
  it('imports neither the connector module nor the WalletConnect SDK until a wallet loads its connector', async () => {
    vi.resetModules();
    vi.doMock('@walletconnect/ethereum-provider', () => sdk.factory());
    vi.doMock('@wagmi/connectors/walletConnect', importOriginal =>
      connectorModule.factory(importOriginal)
    );
    sdk.imported.mockClear();
    connectorModule.imported.mockClear();
    const { WALLET_DEFINITIONS: definitions } = await import('./index.ts');
    const { createRegistry: create } = await import('../registry.ts');

    for (const { platform } of PLATFORMS) {
      const registry = registryFor(platform, definitions, create);
      registry.options();
      for (const { id } of definitions) {
        registry.getWallet(id);
        registry.behaviour(id);
      }
    }

    expect(connectorModule.imported).not.toHaveBeenCalled();
    expect(sdk.imported).not.toHaveBeenCalled();

    const generic = definitions.find(({ id }) => id === 'wc:generic');
    expect(generic).toBeDefined();
    await generic?.loadConnector();

    expect(connectorModule.imported).toHaveBeenCalledTimes(1);
    expect(sdk.imported).toHaveBeenCalledTimes(1);
    expect(sdk.init).not.toHaveBeenCalled();
  });
});
