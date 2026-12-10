import binanceIcon from '../../../../../images/wallets/binance-wallet.svg';
import bitgetIcon from '../../../../../images/wallets/bitkeep-wallet.png';
import browserIcon from '../../../../../images/wallets/browser-wallet.svg';
import coinbaseIcon from '../../../../../images/wallets/coinbase-wallet.svg';
import coreIcon from '../../../../../images/wallets/core-wallet.svg';
import cryptoComIcon from '../../../../../images/wallets/crypto.png';
import metamaskIcon from '../../../../../images/wallets/metamask.svg';
import okxIcon from '../../../../../images/wallets/okx-wallet.svg';
import rabbyIcon from '../../../../../images/wallets/rabby.svg';
import trustIcon from '../../../../../images/wallets/trust-wallet.svg';
import type { DiscoveredWallet } from './discovery-types.ts';
import { isEip1193Provider } from './validate.ts';

type InjectedWindow = Window & { ethereum?: unknown; okxwallet?: unknown };
type ProviderFlags = Record<string, unknown>;
type InjectedWalletInfo = Pick<DiscoveredWallet, 'id' | 'name' | 'icon' | 'rdns'>;
type InjectedWalletMatcher = {
  wallet: InjectedWalletInfo;
  matches: (provider: ProviderFlags) => boolean;
};

const METAMASK_IMPERSONATOR_FLAGS = [
  'isApexWallet',
  'isAvalanche',
  'isBackpack',
  'isBifrost',
  'isBitKeep',
  'isBitski',
  'isBinance',
  'isBlockWallet',
  'isCoinbaseWallet',
  'isDawn',
  'isEnkrypt',
  'isExodus',
  'isFrame',
  'isFrontier',
  'isGamestop',
  'isHyperPay',
  'isImToken',
  'isKuCoinWallet',
  'isMathWallet',
  'isNestWallet',
  'isOkxWallet',
  'isOKExWallet',
  'isOneInchIOSWallet',
  'isOneInchAndroidWallet',
  'isOpera',
  'isPhantom',
  'isZilPay',
  'isPortal',
  'isxPortal',
  'isRabby',
  'isRainbow',
  'isStatus',
  'isTalisman',
  'isTally',
  'isTokenPocket',
  'isTokenary',
  'isTrust',
  'isTrustWallet',
  'isCTRL',
  'isZeal',
  'isCoin98',
  'isMEWwallet',
  'isSafeheron',
  'isSafePal',
  'isWigwam',
  'isZerion',
  'isUniswapWallet',
  '__seif',
  'isDeficonnectProvider',
];

const OKX_WALLET: InjectedWalletInfo = {
  id: 'injected:okx',
  name: 'OKX Wallet',
  icon: okxIcon,
  rdns: 'com.okex.wallet',
};

const BROWSER_WALLET: InjectedWalletInfo = {
  id: 'injected:browser',
  name: 'Browser Wallet',
  icon: browserIcon,
};

function anyFlag(...flags: string[]) {
  return (provider: ProviderFlags): boolean => flags.some(flag => !!provider[flag]);
}

const hasMetaMaskImpersonatorFlag = anyFlag(...METAMASK_IMPERSONATOR_FLAGS);

function isCryptoComOnchain(provider: ProviderFlags): boolean {
  return (
    navigator.userAgent.includes('DeFiWallet') ||
    !!provider.isDeficonnectProvider ||
    (!!provider.isTrust && 'deficonnect' in window)
  );
}

function isMetaMaskImpersonator(provider: ProviderFlags): boolean {
  return (
    hasMetaMaskImpersonatorFlag(provider) ||
    (!!provider.isBraveWallet && !('_events' in provider) && !('_state' in provider))
  );
}

function isMetaMask(provider: ProviderFlags): boolean {
  return !!provider.isMetaMask && !isMetaMaskImpersonator(provider);
}

const INJECTED_WALLET_MATCHERS: InjectedWalletMatcher[] = [
  {
    wallet: {
      id: 'injected:cdc',
      name: 'Crypto.com Onchain',
      icon: cryptoComIcon,
      rdns: 'com.crypto.wallet',
    },
    matches: isCryptoComOnchain,
  },
  {
    wallet: {
      id: 'injected:trust',
      name: 'Trust Wallet',
      icon: trustIcon,
      rdns: 'com.trustwallet.app',
    },
    matches: anyFlag('isTrust', 'isTrustWallet'),
  },
  {
    wallet: {
      id: 'injected:binance',
      name: 'Binance Wallet',
      icon: binanceIcon,
      rdns: 'com.binance.wallet',
    },
    matches: anyFlag('isBinance'),
  },
  {
    wallet: { id: 'injected:core', name: 'Core', icon: coreIcon, rdns: 'app.core.extension' },
    matches: anyFlag('isAvalanche'),
  },
  {
    wallet: {
      id: 'injected:bitget',
      name: 'Bitget Wallet',
      icon: bitgetIcon,
      rdns: 'com.bitget.web3',
    },
    matches: anyFlag('isBitKeep'),
  },
  { wallet: OKX_WALLET, matches: anyFlag('isOkxWallet', 'isOKExWallet', 'isPLC') },
  {
    wallet: { id: 'injected:rabby', name: 'Rabby', icon: rabbyIcon, rdns: 'io.rabby' },
    matches: anyFlag('isRabby'),
  },
  {
    wallet: {
      id: 'injected:coinbase',
      name: 'Coinbase Wallet',
      icon: coinbaseIcon,
      rdns: 'com.coinbase.wallet',
    },
    matches: anyFlag('isCoinbaseWallet', 'isCoinbaseBrowser'),
  },
  {
    wallet: { id: 'injected:metamask', name: 'MetaMask', icon: metamaskIcon, rdns: 'io.metamask' },
    matches: isMetaMask,
  },
];

export const INJECTED_WALLET_ORDER: readonly string[] = [
  ...INJECTED_WALLET_MATCHERS.map(({ wallet }) => wallet.id),
  BROWSER_WALLET.id,
];

function ethereumCandidates(ethereum: unknown): unknown[] {
  if (
    typeof ethereum === 'object' &&
    ethereum !== null &&
    'providers' in ethereum &&
    Array.isArray(ethereum.providers) &&
    ethereum.providers.length > 0
  ) {
    return ethereum.providers;
  }
  return [ethereum];
}

export function detectInjectedWallets(): DiscoveredWallet[] {
  const { ethereum, okxwallet } = window as InjectedWindow;
  const wallets: DiscoveredWallet[] = [];

  if (isEip1193Provider(okxwallet)) {
    wallets.push({ ...OKX_WALLET, provider: okxwallet, source: 'injected' });
  }

  for (const candidate of ethereumCandidates(ethereum)) {
    if (isEip1193Provider(candidate)) {
      const wallet =
        INJECTED_WALLET_MATCHERS.find(({ matches }) => matches(candidate))?.wallet ??
        BROWSER_WALLET;
      wallets.push({ ...wallet, provider: candidate, source: 'injected' });
    }
  }

  return wallets;
}
