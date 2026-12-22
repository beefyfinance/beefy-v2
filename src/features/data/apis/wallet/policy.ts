import { isEqual } from 'lodash-es';
import type { Address } from 'viem';
import type { ChainEntity } from '../../entities/chain.ts';
import type { AutoConnect, ReconnectStatus, WalletConnectionSummary } from './connection-types.ts';
import type { WalletOption } from './registry-types.ts';

export type ActiveConnection = {
  walletId: string;
  address: Address;
  networkChainId: number;
  chainId: ChainEntity['id'] | null;
};

export type AutoConnectEvent =
  | { type: 'connect-succeeded'; walletId: string }
  | { type: 'disconnected' }
  | { type: 'reconnect-fallback'; from: AutoConnect }
  | { type: 'recomputed' };

type AutoConnectState = {
  autoConnect: AutoConnect;
  reconnect: ReconnectStatus;
  active: ActiveConnection | null;
};

export function isEligible(
  connection: Pick<WalletConnectionSummary, 'walletId' | 'providedByEnvironment'>,
  autoConnect: AutoConnect
): boolean {
  switch (autoConnect.mode) {
    case 'off':
      return false;
    case 'wallet':
      return connection.walletId === autoConnect.walletId;
    case 'environment':
      return connection.providedByEnvironment;
  }
}

export function selectActive(
  connections: readonly WalletConnectionSummary[],
  autoConnect: AutoConnect,
  options: readonly WalletOption[],
  address: string | undefined,
  reconnect: ReconnectStatus
): ActiveConnection | null {
  const persisted = address?.toLowerCase();
  const optionOrder = new Map(options.map(({ id }, index) => [id, index]));
  const matchesAddress = ({ accounts }: WalletConnectionSummary) =>
    accounts[0].toLowerCase() === persisted;
  const optionIndex = ({ walletId }: WalletConnectionSummary) =>
    optionOrder.get(walletId) ?? options.length;

  const candidates = connections.filter(
    connection => connection.accounts.length > 0 && isEligible(connection, autoConnect)
  );
  if (candidates.length === 0) {
    return null;
  }
  const [first] = candidates.sort(
    (a, b) =>
      Number(matchesAddress(b)) - Number(matchesAddress(a)) || optionIndex(a) - optionIndex(b)
  );
  const waitsForPersisted =
    autoConnect.mode === 'environment' && reconnect.status === 'pending' && persisted !== undefined;
  if (waitsForPersisted && !matchesAddress(first)) {
    return null;
  }
  return {
    walletId: first.walletId,
    address: first.accounts[0],
    networkChainId: first.networkChainId,
    chainId: first.chainId,
  };
}

export function nextAutoConnect(state: AutoConnectState, event: AutoConnectEvent): AutoConnect {
  const next = transition(state, event);
  return isEqual(next, state.autoConnect) ? state.autoConnect : next;
}

function transition(
  { autoConnect, reconnect, active }: AutoConnectState,
  event: AutoConnectEvent
): AutoConnect {
  switch (event.type) {
    case 'connect-succeeded':
      return { mode: 'wallet', walletId: event.walletId };
    case 'disconnected':
      return { mode: 'off' };
    case 'reconnect-fallback':
      return isEqual(autoConnect, event.from) ? { mode: 'environment' } : autoConnect;
    case 'recomputed':
      return autoConnect.mode === 'environment' && reconnect.status === 'idle' && active
        ? { mode: 'wallet', walletId: active.walletId }
        : autoConnect;
  }
}
