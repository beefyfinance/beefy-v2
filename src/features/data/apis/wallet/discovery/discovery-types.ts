import type { EIP1193Provider } from 'viem';

export type DiscoveredWallet = {
  id: string;
  name: string;
  icon: string;
  rdns?: string;
  provider: EIP1193Provider;
  source: 'eip6963' | 'injected';
};
