// @vitest-environment happy-dom
import type * as CoinbaseWalletConnectorModule from '@wagmi/connectors/coinbaseWallet';
import type { Window as HappyDOMWindow } from 'happy-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type CoinbaseWalletFactory = typeof CoinbaseWalletConnectorModule.coinbaseWallet;

const imports = vi.hoisted(() => ({
  connectorModule: vi.fn<() => Promise<void> | undefined>(),
  sdk: vi.fn<() => Promise<void> | undefined>(),
  coinbaseWallet: vi.fn<CoinbaseWalletFactory>(),
  createCoinbaseWalletSDK: vi.fn(),
}));

async function loadModule() {
  vi.resetModules();
  vi.doMock('@wagmi/connectors/coinbaseWallet', async importOriginal => {
    await imports.connectorModule();
    const actual = await importOriginal<typeof CoinbaseWalletConnectorModule>();
    imports.coinbaseWallet.mockImplementation(actual.coinbaseWallet);
    return { ...actual, coinbaseWallet: imports.coinbaseWallet };
  });
  vi.doMock('@coinbase/wallet-sdk', async () => {
    await imports.sdk();
    return { createCoinbaseWalletSDK: imports.createCoinbaseWalletSDK };
  });
  return import('./coinbase-wallet.ts');
}

function setUrl(url: string) {
  (window as unknown as HappyDOMWindow).happyDOM.setURL(url);
}

function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  imports.connectorModule.mockReset();
  imports.sdk.mockReset();
  imports.coinbaseWallet.mockReset();
  imports.createCoinbaseWalletSDK.mockReset();
});

describe('loadCoinbaseWalletConnector', () => {
  it('imports neither the connector module nor the Coinbase Wallet SDK until it is called', async () => {
    const { loadCoinbaseWalletConnector } = await loadModule();

    expect(imports.connectorModule).not.toHaveBeenCalled();
    expect(imports.sdk).not.toHaveBeenCalled();

    await loadCoinbaseWalletConnector();

    expect(imports.connectorModule).toHaveBeenCalledTimes(1);
    expect(imports.sdk).toHaveBeenCalledTimes(1);
    expect(imports.createCoinbaseWalletSDK).not.toHaveBeenCalled();
  });

  it('starts importing the connector module and the Coinbase Wallet SDK together', async () => {
    const connectorModule = deferred();
    const sdk = deferred();
    imports.connectorModule.mockReturnValueOnce(connectorModule.promise);
    imports.sdk.mockReturnValueOnce(sdk.promise);
    const { loadCoinbaseWalletConnector } = await loadModule();

    const loading = loadCoinbaseWalletConnector();

    await vi.waitFor(() => {
      expect(imports.connectorModule).toHaveBeenCalledTimes(1);
      expect(imports.sdk).toHaveBeenCalledTimes(1);
    });
    connectorModule.resolve();
    sdk.resolve();
    await expect(loading).resolves.toBeTypeOf('function');
  });

  it('creates the connector with only the app name and logo', async () => {
    setUrl('https://app.example.com/vault/x');
    const { loadCoinbaseWalletConnector } = await loadModule();

    await loadCoinbaseWalletConnector();

    expect(imports.coinbaseWallet).toHaveBeenCalledExactlyOnceWith({
      appName: 'Beefy',
      appLogoUrl: 'https://app.example.com/beefy-icon.png',
    });
  });
});
