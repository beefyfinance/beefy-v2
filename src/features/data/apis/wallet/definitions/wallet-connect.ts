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
import { loadWalletConnectConnector } from '../connectors/wallet-connect.ts';
import type { InstallLink, WalletDefinition } from '../registry-types.ts';
import { hasWalletConnectSession } from '../session-check.ts';
import type { WalletGroupId } from './groups.ts';

type WalletConnectWallet = {
  id: string;
  name: string;
  icon: string;
  rdns?: string;
  appLink?: string;
  webLink?: string;
  install?: readonly InstallLink[];
  group?: WalletGroupId;
  anyWallet?: true;
};

function walletConnectWallet({
  id,
  name,
  icon,
  rdns,
  appLink,
  webLink,
  install = [],
  group,
  anyWallet,
}: WalletConnectWallet): WalletDefinition {
  return {
    id,
    name,
    icon,
    rdns,
    loadConnector: () => loadWalletConnectConnector(id),
    hasStoredSession: () => hasWalletConnectSession(id),
    platforms: {
      desktop: {
        connect: 'qr',
        webLink,
        install: install.filter(({ store }) => store === 'chrome'),
      },
      mobile: {
        connect: 'app-link',
        appLink,
        install: install.filter(({ store }) => store !== 'chrome'),
      },
    },
    group,
    anyWallet,
  };
}

export const WC_GENERIC = walletConnectWallet({
  id: 'wc:generic',
  name: 'WalletConnect',
  icon: walletConnectIcon,
  anyWallet: true,
});

export const WC_METAMASK = walletConnectWallet({
  id: 'wc:metamask',
  name: 'MetaMask',
  group: 'more',
  icon: metamaskIcon,
  rdns: 'io.metamask',
  appLink: 'metamask://',
  install: [
    {
      store: 'chrome',
      url: 'https://chrome.google.com/webstore/detail/metamask/nkbihfbeogaeaoehlefnkodbefgpgknn',
    },
    { store: 'app-store', url: 'https://apps.apple.com/us/app/metamask/id1438144202' },
    { store: 'play-store', url: 'https://play.google.com/store/apps/details?id=io.metamask' },
  ],
});

export const WC_TRUST = walletConnectWallet({
  id: 'wc:trust',
  name: 'Trust Wallet',
  group: 'more',
  icon: trustIcon,
  rdns: 'com.trustwallet.app',
  appLink: 'trust://',
  install: [
    {
      store: 'chrome',
      url: 'https://chrome.google.com/webstore/detail/trust-wallet/egjidjbpglichdcondbcbdnbeeppgdph',
    },
    { store: 'app-store', url: 'https://apps.apple.com/app/apple-store/id1288339409' },
    {
      store: 'play-store',
      url: 'https://play.google.com/store/apps/details?id=com.wallet.crypto.trustapp',
    },
  ],
});

export const WC_CDC = walletConnectWallet({
  id: 'wc:cdc',
  name: 'Crypto.com Onchain',
  group: 'more',
  icon: cryptoComIcon,
  rdns: 'com.crypto.wallet',
  appLink: 'dfw://',
  install: [
    {
      store: 'chrome',
      url: 'https://chromewebstore.google.com/detail/cryptocom-wallet-extensio/hifafgmccdpekplomjjkcfgodnhcellj',
    },
    { store: 'app-store', url: 'https://apps.apple.com/US/app/id1512048310?mt=8' },
    { store: 'play-store', url: 'https://play.google.com/store/apps/details?id=com.defi.wallet' },
  ],
});

export const WC_OKX = walletConnectWallet({
  id: 'wc:okx',
  name: 'OKX Wallet',
  group: 'more',
  icon: okxIcon,
  rdns: 'com.okex.wallet',
  appLink: 'okex://main',
  install: [
    {
      store: 'chrome',
      url: 'https://chrome.google.com/webstore/detail/okx-wallet/mcohilncbfahbmgdjkbpemcciiolgcge',
    },
    {
      store: 'app-store',
      url: 'https://apps.apple.com/us/app/okx-buy-bitcoin-eth-crypto/id1327268470',
    },
    { store: 'play-store', url: 'https://play.google.com/store/apps/details?id=com.okinc.okex.gp' },
  ],
});

export const WC_BINANCE = walletConnectWallet({
  id: 'wc:binance',
  name: 'Binance Wallet',
  group: 'more',
  icon: binanceIcon,
  rdns: 'com.binance.wallet',
  appLink: 'bnc://app.binance.com/cedefi/',
  install: [
    {
      store: 'chrome',
      url: 'https://chromewebstore.google.com/detail/binance-wallet/cadiboklkpojfamcoggejbbdjcoiljjk',
    },
    { store: 'web', url: 'https://www.binance.com/en/download' },
  ],
});

export const WC_BITGET = walletConnectWallet({
  id: 'wc:bitget',
  name: 'Bitget Wallet',
  group: 'more',
  icon: bitgetIcon,
  rdns: 'com.bitget.web3',
  appLink: 'bitkeep://',
  install: [
    {
      store: 'chrome',
      url: 'https://chrome.google.com/webstore/detail/bitkeep-crypto-nft-wallet/jiidiaalihmmhddjgbnbgdfflelocpak',
    },
    { store: 'web', url: 'https://web3.bitget.com/en/wallet-download?type=0' },
  ],
});

export const WC_RABBY = walletConnectWallet({
  id: 'wc:rabby',
  name: 'Rabby',
  group: 'more',
  icon: rabbyIcon,
  rdns: 'io.rabby',
  appLink: 'rabby://',
  install: [
    {
      store: 'chrome',
      url: 'https://chrome.google.com/webstore/detail/rabby-wallet/acmacodkjbdgmoleebolmdjonilkdbch',
    },
    {
      store: 'app-store',
      url: 'https://apps.apple.com/us/app/rabby-wallet-crypto-evm/id6474381673',
    },
    {
      store: 'play-store',
      url: 'https://play.google.com/store/apps/details?id=com.debank.rabbymobile',
    },
  ],
});

export const WC_CORE = walletConnectWallet({
  id: 'wc:core',
  name: 'Core',
  group: 'more',
  icon: coreIcon,
  rdns: 'app.core.extension',
  appLink: 'core://',
  install: [
    {
      store: 'chrome',
      url: 'https://chrome.google.com/webstore/detail/core-crypto-wallet-nft-ex/agoakfejjabomempkjlepdflaleeobhb',
    },
    {
      store: 'app-store',
      url: 'https://apps.apple.com/us/app/core-crypto-wallet-nfts/id6443685999',
    },
    {
      store: 'play-store',
      url: 'https://play.google.com/store/apps/details?id=com.avaxwallet&hl=en_US&gl=US',
    },
  ],
});

export const WC_SAFE = walletConnectWallet({
  id: 'wc:safe',
  name: 'Safe{Wallet}',
  group: 'more',
  icon: safeIcon,
  appLink: 'safe://',
  webLink: 'https://app.safe.global/',
  install: [
    { store: 'app-store', url: 'https://apps.apple.com/app/id6748754793' },
    {
      store: 'play-store',
      url: 'https://play.google.com/store/apps/details?id=global.safe.mobileapp',
    },
  ],
});

export const WC_FIREBLOCKS = walletConnectWallet({
  id: 'wc:fireblocks',
  name: 'Fireblocks',
  group: 'more',
  icon: fireblocksIcon,
  appLink: 'fireblocks-wc://',
  webLink: 'https://console.fireblocks.io/v2/',
  install: [
    { store: 'app-store', url: 'https://apps.apple.com/us/app/fireblocks/id1439296596' },
    {
      store: 'play-store',
      url: 'https://play.google.com/store/apps/details?id=com.fireblocks.client&gl=IL',
    },
  ],
});
