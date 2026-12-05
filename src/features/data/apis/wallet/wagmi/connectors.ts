import type { Config, Connector, CreateConnectorFn } from '@wagmi/core';
import type { Address } from 'viem';
import type { WalletEntry } from '../registry-types.ts';
import { clearWalletKeyValueStorage, clearWalletStorage, createWalletStorage } from './storage.ts';

export type ConnectorWallet = Pick<WalletEntry, 'id' | 'name' | 'loadConnector'>;

export type ReconnectResult = 'connected' | 'none' | 'timeout' | 'error';

const creationsByConfig = new WeakMap<Config, Map<string, Promise<Connector>>>();
const walletIdsByUid = new Map<string, string>();
const reconnectAttempts = new WeakMap<Connector, Promise<ReconnectResult>>();
const reconnectCalls = new WeakMap<Connector, Promise<ReconnectResult>>();

export function createWalletConnector(config: Config, wallet: ConnectorWallet): Promise<Connector> {
  const creations = creationsFor(config);
  const cached = creations.get(wallet.id);
  if (cached !== undefined) {
    return cached;
  }
  const creation = setUpConnector(config, wallet);
  creations.set(wallet.id, creation);
  void creation.catch(() => {
    if (creations.get(wallet.id) === creation) {
      creations.delete(wallet.id);
    }
  });
  return creation;
}

export function walletIdForUid(uid: string): string | undefined {
  return walletIdsByUid.get(uid);
}

export async function evictConnector(
  config: Config,
  walletId: string,
  { clearStorage }: { clearStorage: boolean }
): Promise<void> {
  const creations = creationsFor(config);
  const creation = creations.get(walletId);
  creations.delete(walletId);
  const connector = await creation?.catch(() => undefined);
  if (connector) {
    config._internal.connectors.setState(connectors =>
      connectors.filter(({ uid }) => uid !== connector.uid)
    );
    removeConnection(config, connector.uid);
  }
  if (clearStorage) {
    clearWalletStorage(walletId);
    try {
      await clearWalletKeyValueStorage(walletId);
    } catch (error) {
      console.warn('[wallet] storage-clear-failed', { walletId, error });
    }
  }
  console.warn('[wallet] connector-evicted', { walletId });
}

export function removeConnection(config: Config, uid: string): void {
  const connector =
    config.state.connections.get(uid)?.connector ??
    config.connectors.find(connector => connector.uid === uid);
  config.setState(state => {
    if (!state.connections.has(uid)) {
      return state;
    }
    const connections = new Map(state.connections);
    connections.delete(uid);
    return {
      ...state,
      connections,
      current: state.current === uid ? (connections.keys().next().value ?? null) : state.current,
      status:
        connections.size === 0 && state.status === 'connected' ? 'disconnected' : state.status,
    };
  });
  if (connector) {
    listenWhileDisconnected(config, connector);
  }
}

export function reconnectConnector(
  config: Config,
  connector: Connector,
  timeoutMs: number
): Promise<ReconnectResult> {
  if (config.state.connections.has(connector.uid)) {
    return Promise.resolve('connected');
  }
  const inFlight = reconnectCalls.get(connector);
  if (inFlight !== undefined) {
    return inFlight;
  }
  const call = withTimeout(reconnectAttempt(config, connector), timeoutMs);
  reconnectCalls.set(connector, call);
  void call.then(() => {
    if (reconnectCalls.get(connector) === call) {
      reconnectCalls.delete(connector);
    }
  });
  return call;
}

export function pendingReconnect(connector: Connector): Promise<ReconnectResult> | undefined {
  return reconnectCalls.get(connector);
}

function creationsFor(config: Config): Map<string, Promise<Connector>> {
  let creations = creationsByConfig.get(config);
  if (!creations) {
    creations = new Map();
    creationsByConfig.set(config, creations);
  }
  return creations;
}

async function setUpConnector(
  config: Config,
  { id, name, loadConnector }: ConnectorWallet
): Promise<Connector> {
  const inner = await loadConnector();
  const connector = config._internal.connectors.setup(withWalletIdentity(inner, id, name));
  walletIdsByUid.set(connector.uid, id);
  config._internal.connectors.setState(connectors => [...connectors, connector]);
  return connector;
}

function withWalletIdentity(inner: CreateConnectorFn, id: string, name: string): CreateConnectorFn {
  return params => {
    const connector = inner({ ...params, storage: createWalletStorage(id) });
    Object.defineProperties(connector, {
      id: { value: id, enumerable: true },
      name: { value: name, enumerable: true },
    });
    return connector;
  };
}

function reconnectAttempt(config: Config, connector: Connector): Promise<ReconnectResult> {
  let attempt = reconnectAttempts.get(connector);
  if (!attempt) {
    attempt = attemptReconnect(config, connector);
    reconnectAttempts.set(connector, attempt);
    void attempt.then(() => reconnectAttempts.delete(connector));
  }
  return attempt;
}

async function attemptReconnect(config: Config, connector: Connector): Promise<ReconnectResult> {
  try {
    if (!(await connector.getProvider())) {
      return 'none';
    }
    if (!(await connector.isAuthorized())) {
      return 'none';
    }
    const { accounts, chainId } = await connector.connect({ isReconnecting: true });
    if (!hasAccounts(accounts)) {
      return 'none';
    }
    recordConnection(config, connector, accounts, chainId);
    return 'connected';
  } catch (error) {
    console.warn('[wallet] reconnect-failed', { walletId: walletIdForUid(connector.uid), error });
    return 'error';
  }
}

function recordConnection(
  config: Config,
  connector: Connector,
  accounts: readonly [Address, ...Address[]],
  chainId: number
) {
  listenWhileConnected(config, connector);
  config.setState(state => ({
    ...state,
    connections: new Map(state.connections).set(connector.uid, { accounts, chainId, connector }),
    current: state.current ?? connector.uid,
    status: 'connected',
  }));
}

function listenWhileConnected(config: Config, { emitter }: Connector) {
  const { events } = config._internal;
  if (emitter.listenerCount('connect')) {
    emitter.off('connect', events.connect);
  }
  if (!emitter.listenerCount('change')) {
    emitter.on('change', events.change);
  }
  if (!emitter.listenerCount('disconnect')) {
    emitter.on('disconnect', events.disconnect);
  }
}

function listenWhileDisconnected(config: Config, { emitter }: Connector) {
  const { events } = config._internal;
  if (emitter.listenerCount('change')) {
    emitter.off('change', events.change);
  }
  if (emitter.listenerCount('disconnect')) {
    emitter.off('disconnect', events.disconnect);
  }
  if (!emitter.listenerCount('connect')) {
    emitter.on('connect', events.connect);
  }
}

function hasAccounts(accounts: readonly Address[]): accounts is readonly [Address, ...Address[]] {
  return accounts.length > 0;
}

function withTimeout(
  attempt: Promise<ReconnectResult>,
  timeoutMs: number
): Promise<ReconnectResult> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve('timeout'), timeoutMs);
    void attempt.then(result => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}
