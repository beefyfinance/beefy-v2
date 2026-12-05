import type { Address } from 'viem';
import type { ChainEntity } from '../../entities/chain.ts';

export type AutoConnect =
  | { mode: 'environment' }
  | { mode: 'wallet'; walletId: string }
  | { mode: 'off' };

export type ReconnectStatus = { status: 'idle' } | { status: 'pending'; walletId?: string };

export type WalletConnectionSummary = {
  walletId: string;
  accounts: readonly Address[];
  networkChainId: number;
  chainId: ChainEntity['id'] | null;
  providedByEnvironment: boolean;
};
