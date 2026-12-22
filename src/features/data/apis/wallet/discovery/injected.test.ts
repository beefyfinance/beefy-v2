// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { detectInjectedWallets } from './injected.ts';

const globals = window as unknown as Record<string, unknown>;

function fakeProvider(flags: Record<string, unknown> = {}) {
  return { request: vi.fn(), on: vi.fn(), ...flags };
}

function detectedIds() {
  return detectInjectedWallets().map(wallet => wallet.id);
}

const CRYPTO_COM = {
  id: 'injected:cdc',
  name: 'Crypto.com Onchain',
  icon: cryptoComIcon,
  rdns: 'com.crypto.wallet',
};
const TRUST = {
  id: 'injected:trust',
  name: 'Trust Wallet',
  icon: trustIcon,
  rdns: 'com.trustwallet.app',
};
const BINANCE = {
  id: 'injected:binance',
  name: 'Binance Wallet',
  icon: binanceIcon,
  rdns: 'com.binance.wallet',
};
const CORE = { id: 'injected:core', name: 'Core', icon: coreIcon, rdns: 'app.core.extension' };
const BITGET = {
  id: 'injected:bitget',
  name: 'Bitget Wallet',
  icon: bitgetIcon,
  rdns: 'com.bitget.web3',
};
const OKX = { id: 'injected:okx', name: 'OKX Wallet', icon: okxIcon, rdns: 'com.okex.wallet' };
const RABBY = { id: 'injected:rabby', name: 'Rabby', icon: rabbyIcon, rdns: 'io.rabby' };
const COINBASE = {
  id: 'injected:coinbase',
  name: 'Coinbase Wallet',
  icon: coinbaseIcon,
  rdns: 'com.coinbase.wallet',
};
const METAMASK = {
  id: 'injected:metamask',
  name: 'MetaMask',
  icon: metamaskIcon,
  rdns: 'io.metamask',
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

afterEach(() => {
  delete globals.ethereum;
  delete globals.okxwallet;
  delete globals.deficonnect;
  vi.restoreAllMocks();
});

describe('detectInjectedWallets', () => {
  it('returns no wallets when nothing is injected', () => {
    expect(detectInjectedWallets()).toEqual([]);
  });

  it.each([
    { flag: 'isDeficonnectProvider', wallet: CRYPTO_COM },
    { flag: 'isTrust', wallet: TRUST },
    { flag: 'isTrustWallet', wallet: TRUST },
    { flag: 'isBinance', wallet: BINANCE },
    { flag: 'isAvalanche', wallet: CORE },
    { flag: 'isBitKeep', wallet: BITGET },
    { flag: 'isOkxWallet', wallet: OKX },
    { flag: 'isOKExWallet', wallet: OKX },
    { flag: 'isPLC', wallet: OKX },
    { flag: 'isRabby', wallet: RABBY },
    { flag: 'isCoinbaseWallet', wallet: COINBASE },
    { flag: 'isCoinbaseBrowser', wallet: COINBASE },
    { flag: 'isMetaMask', wallet: METAMASK },
  ])('detects $wallet.id from $flag', ({ flag, wallet }) => {
    const provider = fakeProvider({ [flag]: true });
    globals.ethereum = provider;

    expect(detectInjectedWallets()).toEqual([{ ...wallet, provider, source: 'injected' }]);
  });

  it('treats an unknown provider as Browser Wallet without an rdns', () => {
    const provider = fakeProvider();
    globals.ethereum = provider;

    const wallets = detectInjectedWallets();

    expect(wallets).toEqual([
      {
        id: 'injected:browser',
        name: 'Browser Wallet',
        icon: browserIcon,
        provider,
        source: 'injected',
      },
    ]);
    expect(wallets[0]).not.toHaveProperty('rdns');
  });

  it('uses the first matching wallet', () => {
    globals.ethereum = fakeProvider({ isTrust: true, isMetaMask: true });

    expect(detectedIds()).toEqual(['injected:trust']);
  });

  it('returns the candidate object as the provider', () => {
    const provider = fakeProvider({ isMetaMask: true });
    globals.ethereum = provider;

    expect(detectInjectedWallets()[0].provider).toBe(provider);
  });

  describe('Crypto.com Onchain', () => {
    it('detects the extension provider that also claims to be MetaMask', () => {
      globals.ethereum = fakeProvider({ isMetaMask: true, isDeficonnectProvider: true });

      expect(detectedIds()).toEqual(['injected:cdc']);
    });

    it('detects the in-app browser by its user agent', () => {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) DeFiWallet/1.0'
      );
      globals.ethereum = fakeProvider();

      expect(detectedIds()).toEqual(['injected:cdc']);
    });

    it('detects the in-app browser by a Trust flag with window.deficonnect', () => {
      globals.deficonnect = {};
      globals.ethereum = fakeProvider({ isTrust: true });

      expect(detectedIds()).toEqual(['injected:cdc']);
    });

    it('treats a Trust flag without window.deficonnect as Trust Wallet', () => {
      globals.ethereum = fakeProvider({ isTrust: true });

      expect(detectedIds()).toEqual(['injected:trust']);
    });
  });

  describe('MetaMask impersonators', () => {
    it.each(METAMASK_IMPERSONATOR_FLAGS)('does not treat %s as MetaMask', flag => {
      globals.ethereum = fakeProvider({ isMetaMask: true, [flag]: true });

      const ids = detectedIds();

      expect(ids).toHaveLength(1);
      expect(ids).not.toContain('injected:metamask');
    });

    it('treats Brave Wallet without _events or _state as Browser Wallet', () => {
      globals.ethereum = fakeProvider({ isMetaMask: true, isBraveWallet: true });

      expect(detectedIds()).toEqual(['injected:browser']);
    });

    it.each([
      { name: '_events', extra: { _events: {} } },
      { name: '_state', extra: { _state: {} } },
      { name: '_events set to undefined', extra: { _events: undefined } },
    ])('treats Brave Wallet with $name as MetaMask', ({ extra }) => {
      globals.ethereum = fakeProvider({ isMetaMask: true, isBraveWallet: true, ...extra });

      expect(detectedIds()).toEqual(['injected:metamask']);
    });
  });

  describe('window.ethereum.providers', () => {
    it('matches each entry in order instead of window.ethereum', () => {
      const metamask = fakeProvider({ isMetaMask: true });
      const coinbase = fakeProvider({ isCoinbaseWallet: true });
      globals.ethereum = fakeProvider({ isRabby: true, providers: [metamask, coinbase] });

      const wallets = detectInjectedWallets();

      expect(wallets.map(wallet => wallet.id)).toEqual(['injected:metamask', 'injected:coinbase']);
      expect(wallets[0].provider).toBe(metamask);
      expect(wallets[1].provider).toBe(coinbase);
    });

    it('uses window.ethereum when providers is empty', () => {
      const ethereum = fakeProvider({ isMetaMask: true, providers: [] });
      globals.ethereum = ethereum;

      const wallets = detectInjectedWallets();

      expect(wallets.map(wallet => wallet.id)).toEqual(['injected:metamask']);
      expect(wallets[0].provider).toBe(ethereum);
    });

    it('skips entries that are not providers', () => {
      const metamask = fakeProvider({ isMetaMask: true });
      globals.ethereum = fakeProvider({
        providers: ['provider', null, { on: vi.fn() }, { request: vi.fn() }, metamask],
      });

      const wallets = detectInjectedWallets();

      expect(wallets.map(wallet => wallet.id)).toEqual(['injected:metamask']);
      expect(wallets[0].provider).toBe(metamask);
    });
  });

  describe.each([
    { key: 'ethereum', other: 'okxwallet', remaining: 'injected:okx' },
    { key: 'okxwallet', other: 'ethereum', remaining: 'injected:metamask' },
  ])('window.$key that is not a provider', ({ key, other, remaining }) => {
    it.each([
      { name: 'undefined', value: undefined },
      { name: 'a string', value: 'provider' },
      { name: 'an object without request', value: { on: vi.fn() } },
      { name: 'an object without on', value: { request: vi.fn() } },
    ])('is skipped when $name', ({ value }) => {
      globals[key] = value;
      globals[other] = fakeProvider({ isMetaMask: true });

      expect(detectedIds()).toEqual([remaining]);
    });
  });

  describe('window.okxwallet', () => {
    it('is OKX Wallet without a flag, before the window.ethereum candidates', () => {
      const okxwallet = fakeProvider();
      const ethereum = fakeProvider({ isMetaMask: true });
      globals.okxwallet = okxwallet;
      globals.ethereum = ethereum;

      expect(detectInjectedWallets()).toEqual([
        { ...OKX, provider: okxwallet, source: 'injected' },
        { ...METAMASK, provider: ethereum, source: 'injected' },
      ]);
    });

    it('is returned alongside an OKX window.ethereum without de-duplication', () => {
      const okxwallet = fakeProvider();
      const ethereum = fakeProvider({ isOkxWallet: true });
      globals.okxwallet = okxwallet;
      globals.ethereum = ethereum;

      const wallets = detectInjectedWallets();

      expect(wallets.map(wallet => wallet.id)).toEqual(['injected:okx', 'injected:okx']);
      expect(wallets[0].provider).toBe(okxwallet);
      expect(wallets[1].provider).toBe(ethereum);
    });
  });
});
