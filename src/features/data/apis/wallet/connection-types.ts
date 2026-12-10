import type { Address, EIP1193Provider, WalletClient } from 'viem';
import type { ChainEntity } from '../../entities/chain.ts';
import type { PlatformKind } from './platform.ts';
import type { WalletOption } from './registry-types.ts';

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

export type WalletErrorKind =
  | 'load-failed'
  | 'pending-request'
  | 'expired'
  | 'no-accounts'
  | 'unsupported'
  | 'unknown';

export type ConnectStage =
  | { stage: 'loading' }
  | { stage: 'connecting' }
  | { stage: 'qr'; uri: string; webLink?: string }
  | { stage: 'app-link'; uri: string; link: string }
  | { stage: 'success' }
  | { stage: 'rejected' }
  | { stage: 'error'; error: WalletErrorKind; detail?: string };

export type WalletConnectionOptions = {
  chains: ChainEntity[];
  getActiveWalletId: () => string | undefined;
  getAutoConnect: () => AutoConnect;
  onConnectionsChanged: (connections: WalletConnectionSummary[]) => void;
  onOptionsChanged: (
    status: 'ready' | 'failed',
    options: WalletOption[],
    platform: PlatformKind
  ) => void;
  onConnectProgress: (requestId: string, stage: ConnectStage) => void;
  onReconnectStatus: (status: ReconnectStatus) => void;
  onReconnectFallback: (from: AutoConnect) => void;
  onPendingConnectRestored: (walletId: string) => void;
};

export interface IWalletConnectionApi {
  reconnect(): Promise<void>;
  connect(walletId: string, requestId: string): void;
  cancel(requestId: string): void;
  disconnect(walletId: string): Promise<void>;
  switchChain(chainId: ChainEntity['id']): Promise<void>;
  getConnectedViemClient(): Promise<WalletClient>;
  withProviderWrapper<T>(
    wrap: (provider: EIP1193Provider) => EIP1193Provider,
    fn: () => Promise<T>
  ): Promise<T>;
}
