// @vitest-environment happy-dom
import type { EIP1193Provider } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChainEntity } from '../../../entities/chain.ts';
import { buildViemChain } from '../../viem/chains.ts';
import type * as Transports from '../../viem/transports/transports.ts';
import { makeCustomFallbackTransport } from '../../viem/transports/transports.ts';
import { createWagmiConfig } from './config.ts';

const sdk = vi.hoisted(() => ({
  loaded: vi.fn(),
  createCoinbaseWalletSDK: vi.fn(),
  createBaseAccountSDK: vi.fn(),
  ethereumProviderInit: vi.fn(),
}));

vi.mock('../../viem/transports/transports.ts', async importOriginal => {
  const actual = await importOriginal<typeof Transports>();
  return { ...actual, makeCustomFallbackTransport: vi.fn(actual.makeCustomFallbackTransport) };
});

vi.mock('@coinbase/wallet-sdk', () => {
  sdk.loaded('@coinbase/wallet-sdk');
  return { createCoinbaseWalletSDK: sdk.createCoinbaseWalletSDK };
});

vi.mock('@base-org/account', () => {
  sdk.loaded('@base-org/account');
  return { createBaseAccountSDK: sdk.createBaseAccountSDK };
});

vi.mock('@walletconnect/ethereum-provider', () => {
  sdk.loaded('@walletconnect/ethereum-provider');
  const EthereumProvider = { init: sdk.ethereumProviderInit };
  return { EthereumProvider, default: EthereumProvider };
});

const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;

function chain(id: ChainEntity['id'], networkChainId: number, rpc: string[]): ChainEntity {
  const viemFields: Pick<
    ChainEntity,
    'id' | 'name' | 'networkChainId' | 'rpc' | 'explorerUrl' | 'multicall3Address' | 'native'
  > = {
    id,
    name: `Chain ${id}`,
    networkChainId,
    rpc,
    explorerUrl: `https://explorer.${id}.example`,
    multicall3Address: '0xcA11bde05977b3631167028862bE2a173976CA11',
    native: { symbol: 'ETH', oracleId: 'ETH', decimals: 18 },
  };
  return viemFields as ChainEntity;
}

const CHAINS = [
  chain('base', 8453, ['https://rpc-1.base.example', 'https://rpc-2.base.example']),
  chain('arbitrum', 42161, ['https://rpc.arbitrum.example']),
];

function announcingWallet() {
  const provider = { request: vi.fn(), on: vi.fn(), removeListener: vi.fn() };
  const announce = () =>
    window.dispatchEvent(
      new CustomEvent('eip6963:announceProvider', {
        detail: Object.freeze({
          info: {
            uuid: '350670db-19fa-4704-a166-e52e178b59d2',
            name: 'Announced Wallet',
            icon: ICON,
            rdns: 'com.announced',
          },
          provider: provider as unknown as EIP1193Provider,
        }),
      })
    );
  window.addEventListener('eip6963:requestProvider', announce);
  return {
    announce,
    stop: () => window.removeEventListener('eip6963:requestProvider', announce),
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('createWagmiConfig', () => {
  it('has no storage', () => {
    const config = createWagmiConfig(CHAINS);

    expect(config.storage).toBeNull();
  });

  it('maps every chain with buildViemChain', () => {
    const config = createWagmiConfig(CHAINS);

    expect(config.chains.map(({ id }) => id)).toEqual([8453, 42161]);
    expect(config.chains).toEqual(CHAINS.map(buildViemChain));
  });

  it("creates a transport per chain from that chain's rpc list", () => {
    const config = createWagmiConfig(CHAINS);

    const create = vi.mocked(makeCustomFallbackTransport);
    expect(create.mock.calls).toEqual(CHAINS.map(({ rpc }) => [rpc]));
    expect(
      Object.keys(config._internal.transports)
        .map(Number)
        .sort((a, b) => a - b)
    ).toEqual([8453, 42161]);
    CHAINS.forEach(({ networkChainId }, i) => {
      expect(config._internal.transports[networkChainId]).toBe(create.mock.results[i]?.value);
    });
  });

  it('throws when given no chains', () => {
    expect(() => createWagmiConfig([])).toThrow();
  });

  it('has no connectors, even when an EIP-6963 wallet announces itself before and after creation', async () => {
    const wallet = announcingWallet();
    try {
      wallet.announce();
      const config = createWagmiConfig(CHAINS);
      wallet.announce();
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(config.connectors).toEqual([]);
      expect(config._internal.mipd).toBeUndefined();
    } finally {
      wallet.stop();
    }
  });

  it('loads no wallet SDK when imported or created', async () => {
    vi.resetModules();
    const { createWagmiConfig } = await import('./config.ts');

    createWagmiConfig(CHAINS);
    await vi.dynamicImportSettled();

    expect(sdk.loaded).not.toHaveBeenCalled();
    expect(sdk.createCoinbaseWalletSDK).not.toHaveBeenCalled();
    expect(sdk.createBaseAccountSDK).not.toHaveBeenCalled();
    expect(sdk.ethereumProviderInit).not.toHaveBeenCalled();
  });
});
