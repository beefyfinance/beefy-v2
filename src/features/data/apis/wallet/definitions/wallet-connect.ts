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
import type { WalletDefinition } from '../registry-types.ts';
import { hasWalletConnectSession } from '../session-check.ts';
import type { WalletGroupId } from './groups.ts';

type WalletConnectWallet = {
  id: string;
  name: string;
  icon: string;
  rdns?: string;
  appLink?: string;
  webLink?: string;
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
      },
      mobile: {
        connect: 'app-link',
        appLink,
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
});

export const WC_TRUST = walletConnectWallet({
  id: 'wc:trust',
  name: 'Trust Wallet',
  group: 'more',
  icon: trustIcon,
  rdns: 'com.trustwallet.app',
  appLink: 'trust://',
});

export const WC_CDC = walletConnectWallet({
  id: 'wc:cdc',
  name: 'Crypto.com Onchain',
  group: 'more',
  icon: cryptoComIcon,
  rdns: 'com.crypto.wallet',
  appLink: 'dfw://',
});

export const WC_OKX = walletConnectWallet({
  id: 'wc:okx',
  name: 'OKX Wallet',
  group: 'more',
  icon: okxIcon,
  rdns: 'com.okex.wallet',
  appLink: 'okex://main',
});

export const WC_BINANCE = walletConnectWallet({
  id: 'wc:binance',
  name: 'Binance Wallet',
  group: 'more',
  icon: binanceIcon,
  rdns: 'com.binance.wallet',
  appLink: 'bnc://app.binance.com/cedefi/',
});

export const WC_BITGET = walletConnectWallet({
  id: 'wc:bitget',
  name: 'Bitget Wallet',
  group: 'more',
  icon: bitgetIcon,
  rdns: 'com.bitget.web3',
  appLink: 'bitkeep://',
});

export const WC_RABBY = walletConnectWallet({
  id: 'wc:rabby',
  name: 'Rabby',
  group: 'more',
  icon: rabbyIcon,
  rdns: 'io.rabby',
  appLink: 'rabby://',
});

export const WC_CORE = walletConnectWallet({
  id: 'wc:core',
  name: 'Core',
  group: 'more',
  icon: coreIcon,
  rdns: 'app.core.extension',
  appLink: 'core://',
});

export const WC_SAFE = walletConnectWallet({
  id: 'wc:safe',
  name: 'Safe{Wallet}',
  group: 'more',
  icon: safeIcon,
  appLink: 'safe://',
  webLink: 'https://app.safe.global/',
});

export const WC_FIREBLOCKS = walletConnectWallet({
  id: 'wc:fireblocks',
  name: 'Fireblocks',
  group: 'more',
  icon: fireblocksIcon,
  appLink: 'fireblocks-wc://',
  webLink: 'https://console.fireblocks.io/v2/',
});
