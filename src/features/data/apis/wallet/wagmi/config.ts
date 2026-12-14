import type { Config } from '@wagmi/core';
import { createConfig } from '@wagmi/core';
import type { ChainEntity } from '../../../entities/chain.ts';
import { buildViemChain } from '../../viem/chains.ts';
import { makeCustomFallbackTransport } from '../../viem/transports/transports.ts';

export function createWagmiConfig(chains: ChainEntity[]): Config {
  const [first, ...rest] = chains.map(buildViemChain);
  if (!first) {
    throw new Error('Wagmi config needs at least one chain');
  }
  return createConfig({
    chains: [first, ...rest],
    transports: Object.fromEntries(
      chains.map(chain => [chain.networkChainId, makeCustomFallbackTransport(chain.rpc)])
    ),
    connectors: [],
    multiInjectedProviderDiscovery: false,
    storage: null,
  });
}
