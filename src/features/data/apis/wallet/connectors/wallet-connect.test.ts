// @vitest-environment happy-dom
import type * as WalletConnectConnectorModule from '@wagmi/connectors/walletConnect';
import type { Window as HappyDOMWindow } from 'happy-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAppMetadata } from '../app-metadata.ts';

type WalletConnectFactory = typeof WalletConnectConnectorModule.walletConnect;

const imports = vi.hoisted(() => ({
  connectorModule: vi.fn<() => Promise<void> | undefined>(),
  sdk: vi.fn<() => Promise<void> | undefined>(),
  walletConnect: vi.fn<WalletConnectFactory>(),
}));

const PROJECT_ID = 'af38b343e1be64b27c3e4a272cb453b9';

async function loadModule() {
  vi.resetModules();
  vi.doMock('@wagmi/connectors/walletConnect', async importOriginal => {
    await imports.connectorModule();
    const actual = await importOriginal<typeof WalletConnectConnectorModule>();
    imports.walletConnect.mockImplementation(actual.walletConnect);
    return { ...actual, walletConnect: imports.walletConnect };
  });
  vi.doMock('@walletconnect/ethereum-provider', async () => {
    await imports.sdk();
    return { EthereumProvider: { init: vi.fn() } };
  });
  return import('./wallet-connect.ts');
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
  imports.walletConnect.mockReset();
});

describe('loadWalletConnectConnector', () => {
  it('imports neither the connector module nor the WalletConnect SDK until it is called', async () => {
    const { loadWalletConnectConnector } = await loadModule();

    expect(imports.connectorModule).not.toHaveBeenCalled();
    expect(imports.sdk).not.toHaveBeenCalled();

    await loadWalletConnectConnector('wc:x');

    expect(imports.connectorModule).toHaveBeenCalledTimes(1);
    expect(imports.sdk).toHaveBeenCalledTimes(1);
  });

  it('starts importing the connector module and the WalletConnect SDK together', async () => {
    const connectorModule = deferred();
    const sdk = deferred();
    imports.connectorModule.mockReturnValueOnce(connectorModule.promise);
    imports.sdk.mockReturnValueOnce(sdk.promise);
    const { loadWalletConnectConnector } = await loadModule();

    const loading = loadWalletConnectConnector('wc:x');

    await vi.waitFor(() => {
      expect(imports.connectorModule).toHaveBeenCalledTimes(1);
      expect(imports.sdk).toHaveBeenCalledTimes(1);
    });
    connectorModule.resolve();
    sdk.resolve();
    await expect(loading).resolves.toBeTypeOf('function');
  });

  it("creates the connector with the wallet's storage prefix and key-value storage, no QR modal and the app metadata", async () => {
    setUrl('https://app.example.com/vault/x');
    const { loadWalletConnectConnector } = await loadModule();

    await loadWalletConnectConnector('wc:x');

    expect(imports.walletConnect).toHaveBeenCalledExactlyOnceWith({
      projectId: PROJECT_ID,
      customStoragePrefix: 'wc:x',
      storage: expect.objectContaining({ getItem: expect.any(Function) }),
      showQrModal: false,
      metadata: {
        name: 'Beefy',
        description: getAppMetadata().description,
        url: 'https://app.example.com',
        icons: ['https://app.example.com/beefy-icon.png'],
      },
    });
  });
});
