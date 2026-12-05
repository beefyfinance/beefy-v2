// @vitest-environment happy-dom
import type * as BaseAccountConnectorModule from '@wagmi/connectors/baseAccount';
import type { Window as HappyDOMWindow } from 'happy-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type BaseAccountFactory = typeof BaseAccountConnectorModule.baseAccount;

const imports = vi.hoisted(() => ({
  connectorModule: vi.fn<() => Promise<void> | undefined>(),
  sdk: vi.fn<() => Promise<void> | undefined>(),
  baseAccount: vi.fn<BaseAccountFactory>(),
  createBaseAccountSDK: vi.fn(),
}));

async function loadModule() {
  vi.resetModules();
  vi.doMock('@wagmi/connectors/baseAccount', async importOriginal => {
    await imports.connectorModule();
    const actual = await importOriginal<typeof BaseAccountConnectorModule>();
    imports.baseAccount.mockImplementation(actual.baseAccount);
    return { ...actual, baseAccount: imports.baseAccount };
  });
  vi.doMock('@base-org/account', async () => {
    await imports.sdk();
    return { createBaseAccountSDK: imports.createBaseAccountSDK };
  });
  return import('./base-account.ts');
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
  imports.baseAccount.mockReset();
  imports.createBaseAccountSDK.mockReset();
});

describe('loadBaseAccountConnector', () => {
  it('imports neither the connector module nor the Base Account SDK until it is called', async () => {
    const { loadBaseAccountConnector } = await loadModule();

    expect(imports.connectorModule).not.toHaveBeenCalled();
    expect(imports.sdk).not.toHaveBeenCalled();

    await loadBaseAccountConnector();

    expect(imports.connectorModule).toHaveBeenCalledTimes(1);
    expect(imports.sdk).toHaveBeenCalledTimes(1);
    expect(imports.createBaseAccountSDK).not.toHaveBeenCalled();
  });

  it('starts importing the connector module and the Base Account SDK together', async () => {
    const connectorModule = deferred();
    const sdk = deferred();
    imports.connectorModule.mockReturnValueOnce(connectorModule.promise);
    imports.sdk.mockReturnValueOnce(sdk.promise);
    const { loadBaseAccountConnector } = await loadModule();

    const loading = loadBaseAccountConnector();

    await vi.waitFor(() => {
      expect(imports.connectorModule).toHaveBeenCalledTimes(1);
      expect(imports.sdk).toHaveBeenCalledTimes(1);
    });
    connectorModule.resolve();
    sdk.resolve();
    await expect(loading).resolves.toBeTypeOf('function');
  });

  it('creates the connector with only the app name and logo, and telemetry off', async () => {
    setUrl('https://app.example.com/vault/x');
    const { loadBaseAccountConnector } = await loadModule();

    await loadBaseAccountConnector();

    expect(imports.baseAccount).toHaveBeenCalledExactlyOnceWith({
      appName: 'Beefy',
      appLogoUrl: 'https://app.example.com/beefy-icon.png',
      preference: { telemetry: false },
    });
  });
});
