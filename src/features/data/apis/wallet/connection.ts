import type { Config, Connection, Connector } from '@wagmi/core';
import {
  ChainNotConfiguredError,
  ConnectorNotConnectedError,
  connect as wagmiConnect,
  switchChain as wagmiSwitchChain,
  watchConnections,
  watchConnectors,
} from '@wagmi/core';
import { isEqual } from 'lodash-es';
import type { EIP1193Provider, WalletClient } from 'viem';
import { createWalletClient, custom } from 'viem';
import { safeStorage } from '../../../../helpers/storage.ts';
import type { ChainEntity } from '../../entities/chain.ts';
import { formatAppLink } from './app-links.ts';
import type {
  AutoConnect,
  ConnectStage,
  IWalletConnectionApi,
  WalletConnectionOptions,
  WalletConnectionSummary,
} from './connection-types.ts';
import { WALLET_DEFINITIONS } from './definitions/index.ts';
import type { Discovery } from './discovery/discovery.ts';
import { createDiscovery } from './discovery/discovery.ts';
import {
  readPendingConnect,
  removePendingConnect,
  writePendingConnect,
} from './pending-connect.ts';
import { detectPlatform, type Platform, platformKind } from './platform.ts';
import { isEligible } from './policy.ts';
import type { Registry } from './registry.ts';
import { createRegistry } from './registry.ts';
import type { PlatformBehaviour } from './registry-types.ts';
import { createWagmiConfig } from './wagmi/config.ts';
import type { ReconnectResult } from './wagmi/connectors.ts';
import {
  pendingReconnect,
  reconnectConnector,
  removeConnection,
  walletIdForUid,
} from './wagmi/connectors.ts';
import { walletKeyValueStorage } from './wagmi/storage.ts';
import { isUserRejection, toWalletError } from './wallet-errors.ts';

const DEEP_LINK_KEY = 'WALLETCONNECT_DEEPLINK_CHOICE';
const WAIT_TIMEOUT_MS = 10_000;
const LOAD_TIMEOUT_MS = 20_000;
const DISCONNECT_TIMEOUT_MS = 3_000;
const RECONNECT_DEADLINE_MS = 20_000;
const RECONNECT_TIMEOUT_MS = 10_000;
const SESSION_CHECK_TIMEOUT_MS = 3_000;
const LISTING_TIMEOUT_MS = 3_000;

type FallbackReason = 'unknown-wallet' | 'not-found' | 'hidden' | 'no-session' | 'no-connection';

type ReconnectRun = {
  readonly from: AutoConnect;
  readonly ended: Promise<void>;
  stopped: boolean;
  stop(): void;
};

type AttemptKind = 'injected' | 'popup' | 'walletconnect';

type Attempt = {
  readonly walletId: string;
  readonly kind: AttemptKind;
  readonly behaviour: PlatformBehaviour | undefined;
  readonly order: number;
  stage: ConnectStage;
  connector?: Connector;
  connectCalled: boolean;
  appLinkShown: boolean;
  stopListening?: () => void;
};

type ProviderWrapper = (provider: EIP1193Provider) => EIP1193Provider;

class StepTimeoutError extends Error {}

export class WalletConnectionApi implements IWalletConnectionApi {
  private readonly config: Config;
  private readonly registry: Registry | undefined;
  private readonly chainIds: Map<number, ChainEntity['id']>;
  private readonly attempts = new Set<Attempt>();
  private readonly succeeded = new Map<string, number>();
  private readonly discarding = new Set<string>();
  private readonly disconnects = new Map<string, Promise<void>>();
  private attached: { requestId: string; attempt: Attempt } | undefined;
  private attemptCount = 0;
  private summaries: WalletConnectionSummary[] = [];
  private wrapProvider: ProviderWrapper | undefined;
  private readonly listingWaiters = new Set<() => void>();
  private readonly loggedReconnects = new WeakSet<Promise<ReconnectResult>>();
  private reconnectRun: ReconnectRun | undefined;
  private reconnectStarted = false;

  constructor(private readonly options: WalletConnectionOptions) {
    this.config = createWagmiConfig(options.chains);
    this.chainIds = new Map(options.chains.map(({ id, networkChainId }) => [networkChainId, id]));
    const discovery = createDiscovery();
    const platform = detectPlatform({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
    });
    this.registry = this.createRegistry(discovery, platform);
    this.registry?.subscribe(list => {
      options.onOptionsChanged('ready', list, platformKind(platform));
      for (const check of this.listingWaiters) {
        check();
      }
    });
    discovery.start();
    safeStorage.removeItem(DEEP_LINK_KEY);
    watchConnections(this.config, { onChange: () => this.emitSummaries() });
    watchConnectors(this.config, {
      onChange: (connectors, previous) => this.reconnectAddedConnectors(connectors, previous),
    });
  }

  async reconnect(): Promise<void> {
    this.reconnectStarted = true;
    const run = createReconnectRun(this.options.getAutoConnect());
    this.reconnectRun = run;
    const deadline = setTimeout(() => run.stop(), RECONNECT_DEADLINE_MS);
    this.options.onReconnectStatus({ status: 'pending' });
    try {
      await Promise.race([this.runReconnect(run), run.ended]);
    } finally {
      clearTimeout(deadline);
      run.stop();
      this.options.onReconnectStatus({ status: 'idle' });
    }
  }

  connect(walletId: string, requestId: string): void {
    this.reconnectRun?.stop();
    const behaviour = this.registry?.behaviour(walletId);
    const kind = attemptKind(behaviour);
    const inFlight = kind === 'popup' ? this.latestInFlight(walletId) : undefined;
    if (inFlight) {
      this.attach(requestId, inFlight);
      this.emit(inFlight, inFlight.stage);
      return;
    }
    const attempt: Attempt = {
      walletId,
      kind,
      behaviour,
      order: ++this.attemptCount,
      stage: { stage: 'loading' },
      connectCalled: false,
      appLinkShown: false,
    };
    this.attempts.add(attempt);
    this.attach(requestId, attempt);
    this.emit(attempt, attempt.stage);
    void this.run(attempt);
  }

  cancel(requestId: string): void {
    if (this.attached?.requestId !== requestId) {
      return;
    }
    const { attempt } = this.attached;
    this.attached = undefined;
    this.detached(attempt);
    removePendingConnect();
    this.emitSummaries();
  }

  disconnect(walletId: string): Promise<void> {
    this.reconnectRun?.stop();
    return this.disconnectOnce(walletId);
  }

  async switchChain(chainId: ChainEntity['id']): Promise<void> {
    const { connector } = this.activeConnection();
    const chain = this.options.chains.find(({ id }) => id === chainId);
    if (!chain) {
      throw new ChainNotConfiguredError();
    }
    await wagmiSwitchChain(this.config, { connector, chainId: chain.networkChainId });
  }

  async getConnectedViemClient(): Promise<WalletClient> {
    const wrap = this.wrapProvider ?? (provider => provider);
    const {
      accounts: [account],
      connector,
    } = this.activeConnection();
    const provider = (await connector.getProvider()) as EIP1193Provider;
    return createWalletClient({ account, transport: custom(wrap(provider), { retryCount: 0 }) });
  }

  async withProviderWrapper<T>(wrap: ProviderWrapper, fn: () => Promise<T>): Promise<T> {
    const previous = this.wrapProvider;
    this.wrapProvider = wrap;
    try {
      return await fn();
    } finally {
      this.wrapProvider = previous;
    }
  }

  private createRegistry(discovery: Discovery, platform: Platform): Registry | undefined {
    try {
      return createRegistry({
        definitions: WALLET_DEFINITIONS,
        discovery,
        platform,
        config: this.config,
      });
    } catch (error) {
      console.warn('[wallet] registry-failed', { error });
      this.options.onOptionsChanged('failed', [], platformKind(platform));
      return undefined;
    }
  }

  private async runReconnect(run: ReconnectRun): Promise<void> {
    const registry = this.registry;
    if (!registry) {
      return;
    }
    try {
      await this.restorePendingConnect(run);
      if (run.stopped) {
        return;
      }
      if (run.from.mode === 'wallet') {
        await this.reconnectSaved(run, registry, run.from.walletId);
      } else if (run.from.mode === 'environment') {
        await this.reconnectEnvironment(run);
      }
    } catch (error) {
      console.warn('[wallet] reconnect-error', { error });
    }
  }

  private async restorePendingConnect(run: ReconnectRun): Promise<void> {
    const pending = readPendingConnect();
    removePendingConnect();
    if (!pending) {
      return;
    }
    const { walletId } = pending;
    if ((await this.storedSession(walletId)) !== true || run.stopped) {
      return;
    }
    const result = await this.reconnectWallet(walletId, run);
    if (result === 'connected' && !run.stopped) {
      this.options.onPendingConnectRestored(walletId);
      this.writeDeepLink(walletId, this.registry?.behaviour(walletId)?.appLink);
    }
  }

  private async reconnectSaved(
    run: ReconnectRun,
    registry: Registry,
    walletId: string
  ): Promise<void> {
    if (registry.isProvidedByEnvironment(walletId)) {
      const listed = await this.waitUntilListed(walletId);
      if (run.stopped) {
        return;
      }
      if (!listed) {
        return this.fallBack(run, 'not-found');
      }
      await this.reconnectWallet(walletId, run);
      return;
    }
    if (!registry.getWallet(walletId)) {
      return this.fallBack(run, 'unknown-wallet');
    }
    if (!this.isListed(walletId)) {
      return this.fallBack(run, 'hidden');
    }
    const session = await this.storedSession(walletId);
    if (run.stopped || session === undefined) {
      return;
    }
    if (!session) {
      return this.fallBack(run, 'no-session');
    }
    this.options.onReconnectStatus({ status: 'pending', walletId });
    const result = await this.reconnectWallet(walletId, run);
    if (!run.stopped && result === 'none') {
      return this.fallBack(run, 'no-connection');
    }
  }

  private async fallBack(run: ReconnectRun, reason: FallbackReason): Promise<void> {
    console.warn('[wallet] reconnect-fallback', { from: run.from, reason });
    this.options.onReconnectFallback(run.from);
    await this.reconnectEnvironment(run);
  }

  private async reconnectEnvironment(run: ReconnectRun): Promise<void> {
    const found = (this.registry?.options() ?? []).filter(
      ({ providedByEnvironment }) => providedByEnvironment
    );
    await Promise.all(found.map(({ id }) => this.reconnectWallet(id, run)));
  }

  private async reconnectWallet(
    walletId: string,
    run?: ReconnectRun
  ): Promise<ReconnectResult | undefined> {
    let connector: Connector;
    try {
      connector = await this.connectorFor(walletId);
    } catch (error) {
      console.warn('[wallet] reconnect-load-failed', { walletId, error });
      return 'error';
    }
    if (run?.stopped) {
      return undefined;
    }
    return this.reconnectAndLog(walletId, connector);
  }

  private reconnectAndLog(walletId: string, connector: Connector): Promise<ReconnectResult> {
    const call = reconnectConnector(this.config, connector, RECONNECT_TIMEOUT_MS);
    if (!this.loggedReconnects.has(call)) {
      this.loggedReconnects.add(call);
      void call.then(result => logReconnectResult(walletId, result));
    }
    return call;
  }

  private async storedSession(walletId: string): Promise<boolean | undefined> {
    const wallet = this.registry?.getWallet(walletId);
    if (!wallet) {
      return false;
    }
    if (!wallet.hasStoredSession) {
      return true;
    }
    try {
      return await withTimeout(wallet.hasStoredSession(), SESSION_CHECK_TIMEOUT_MS);
    } catch (error) {
      if (error instanceof StepTimeoutError) {
        console.warn('[wallet] session-check-timeout', { walletId });
      } else {
        console.warn('[wallet] session-check-failed', { walletId, error });
      }
      return undefined;
    }
  }

  private async waitUntilListed(walletId: string): Promise<boolean> {
    let stopWaiting = () => {};
    const listed = new Promise<void>(resolve => {
      const check = () => {
        if (this.isListed(walletId)) {
          resolve();
        }
      };
      this.listingWaiters.add(check);
      stopWaiting = () => this.listingWaiters.delete(check);
      check();
    });
    try {
      return await settlesWithin(listed, LISTING_TIMEOUT_MS);
    } finally {
      stopWaiting();
    }
  }

  private isListed(walletId: string): boolean {
    return this.registry?.options().some(({ id }) => id === walletId) ?? false;
  }

  private reconnectAddedConnectors(
    connectors: readonly Connector[],
    previous: readonly Connector[]
  ) {
    if (!this.reconnectStarted) {
      return;
    }
    const known = new Set(previous.map(({ uid }) => uid));
    for (const connector of connectors) {
      const walletId = walletIdForUid(connector.uid);
      if (!known.has(connector.uid) && walletId !== undefined && this.isReconnectable(walletId)) {
        void this.reconnectAndLog(walletId, connector);
      }
    }
  }

  private isReconnectable(walletId: string): boolean {
    return (
      !!this.registry?.isProvidedByEnvironment(walletId) &&
      this.options.getActiveWalletId() === undefined &&
      isEligible({ walletId, providedByEnvironment: true }, this.options.getAutoConnect())
    );
  }

  private async run(attempt: Attempt): Promise<void> {
    await this.waitForWallet(attempt.walletId);
    if (!this.isAttached(attempt)) {
      return this.stop(attempt);
    }

    let connector: Connector;
    try {
      connector = await withTimeout(this.loadConnector(attempt.walletId), LOAD_TIMEOUT_MS);
    } catch (error) {
      void this.registry?.evictConnector(attempt.walletId);
      return this.end(attempt, loadFailure(error));
    }
    if (!this.isAttached(attempt)) {
      return this.stop(attempt);
    }
    attempt.connector = connector;

    if (this.isAdoptable(connector)) {
      return this.end(attempt, { stage: 'success' });
    }

    this.emit(attempt, { stage: 'connecting' });
    attempt.stopListening = this.listenForUri(attempt, connector);
    attempt.connectCalled = true;
    let result: ConnectStage;
    try {
      const { accounts } = await wagmiConnect(this.config, { connector });
      result =
        accounts.length > 0 ? { stage: 'success' } : { stage: 'error', error: 'no-accounts' };
    } catch (error) {
      if (this.joinEarlierAttempt(attempt, error)) {
        return;
      }
      result = isUserRejection(error)
        ? { stage: 'rejected' }
        : { stage: 'error', ...toWalletError(error) };
    }
    if (result.stage === 'error' && result.error === 'no-accounts') {
      await this.disconnectOnce(attempt.walletId);
    }
    this.end(attempt, result);
  }

  private async waitForWallet(walletId: string): Promise<void> {
    const connector = this.config.connectors.find(({ uid }) => walletIdForUid(uid) === walletId);
    const pending = [this.disconnects.get(walletId), connector && pendingReconnect(connector)];
    const inFlight = pending.filter(promise => promise !== undefined);
    if (inFlight.length === 0) {
      return;
    }
    if (!(await settlesWithin(Promise.all(inFlight), WAIT_TIMEOUT_MS))) {
      console.warn('[wallet] connect-wait-timeout', { walletId });
    }
  }

  private async loadConnector(walletId: string): Promise<Connector> {
    const connector = await this.connectorFor(walletId);
    await connector.getProvider();
    return connector;
  }

  private connectorFor(walletId: string): Promise<Connector> {
    return this.registry
      ? this.registry.getConnector(walletId)
      : Promise.reject(new Error('Wallet list unavailable'));
  }

  private isAdoptable({ uid }: Connector): boolean {
    const connection = this.config.state.connections.get(uid);
    return !!connection && connection.accounts.length > 0 && !this.discarding.has(uid);
  }

  private listenForUri(attempt: Attempt, connector: Connector): () => void {
    const onMessage = ({ type, data }: { type: string; data?: unknown }) => {
      if (type !== 'display_uri' || typeof data !== 'string') {
        return;
      }
      const stage = uriStage(attempt.behaviour, data);
      if (stage) {
        attempt.appLinkShown ||= stage.stage === 'app-link';
        writePendingConnect(attempt.walletId);
        this.emit(attempt, stage);
      }
    };
    connector.emitter.on('message', onMessage);
    return () => connector.emitter.off('message', onMessage);
  }

  private joinEarlierAttempt(attempt: Attempt, error: unknown): boolean {
    if (
      attempt.kind !== 'injected' ||
      !this.attached ||
      this.attached.attempt !== attempt ||
      toWalletError(error).error !== 'pending-request'
    ) {
      return false;
    }
    const earlier = this.latestInFlight(attempt.walletId, attempt.order);
    if (!earlier) {
      return false;
    }
    this.release(attempt);
    removePendingConnect();
    this.attached = { requestId: this.attached.requestId, attempt: earlier };
    this.emit(earlier, earlier.stage);
    this.emitSummaries();
    return true;
  }

  private end(attempt: Attempt, stage: ConnectStage) {
    attempt.stage = stage;
    if (this.isAttached(attempt)) {
      this.deliver(attempt, stage);
    } else if (stage.stage === 'success') {
      this.release(attempt);
      if (!this.hasNewerSuccess(attempt)) {
        void this.discard(attempt);
      }
    } else {
      this.release(attempt);
      console.warn('[wallet] connect-detached-failed', { walletId: attempt.walletId, stage });
    }
    this.emitSummaries();
  }

  private deliver(attempt: Attempt, stage: ConnectStage) {
    const requestId = this.attached!.requestId;
    this.attached = undefined;
    this.release(attempt);
    removePendingConnect();
    if (stage.stage === 'success') {
      this.succeeded.set(
        attempt.walletId,
        Math.max(this.succeeded.get(attempt.walletId) ?? 0, attempt.order)
      );
      if (attempt.appLinkShown) {
        this.writeDeepLink(attempt.walletId, attempt.behaviour?.appLink);
      }
    }
    this.options.onConnectProgress(requestId, stage);
  }

  private stop(attempt: Attempt) {
    this.attempts.delete(attempt);
  }

  private release(attempt: Attempt) {
    this.attempts.delete(attempt);
    attempt.stopListening?.();
  }

  private async discard({ walletId, connector }: Attempt) {
    const uid = connector!.uid;
    this.discarding.add(uid);
    await this.disconnectOnce(walletId);
    this.discarding.delete(uid);
    this.emitSummaries();
  }

  private hasNewerSuccess({ walletId, order }: Attempt): boolean {
    return (this.succeeded.get(walletId) ?? 0) > order;
  }

  private writeDeepLink(walletId: string, href: string | undefined) {
    const name = this.registry?.getWallet(walletId)?.name;
    if (!href || !name) {
      return;
    }
    walletKeyValueStorage(walletId)
      .setItem(DEEP_LINK_KEY, { href, name })
      .catch((error: unknown) => {
        console.warn('[wallet] deep-link-write-failed', { walletId, error });
      });
  }

  private attach(requestId: string, attempt: Attempt) {
    const previous = this.attached?.attempt;
    this.attached = { requestId, attempt };
    if (previous && previous !== attempt) {
      this.detached(previous);
    }
    this.emitSummaries();
  }

  private detached(attempt: Attempt) {
    if (attempt.connectCalled && this.attempts.has(attempt)) {
      this.config.setState(state => ({
        ...state,
        status: state.current ? 'connected' : 'disconnected',
      }));
    }
  }

  private isAttached(attempt: Attempt): boolean {
    return this.attached?.attempt === attempt;
  }

  private emit(attempt: Attempt, stage: ConnectStage) {
    attempt.stage = stage;
    if (this.attached?.attempt === attempt) {
      this.options.onConnectProgress(this.attached.requestId, stage);
    }
  }

  private latestInFlight(walletId: string, before = Infinity): Attempt | undefined {
    let latest: Attempt | undefined;
    for (const attempt of this.attempts) {
      if (attempt.walletId === walletId && attempt.order < before) {
        latest = attempt;
      }
    }
    return latest;
  }

  private disconnectOnce(walletId: string): Promise<void> {
    const inFlight = this.disconnects.get(walletId);
    if (inFlight !== undefined) {
      return inFlight;
    }
    const disconnecting = this.disconnectWallet(walletId).finally(() => {
      if (this.disconnects.get(walletId) === disconnecting) {
        this.disconnects.delete(walletId);
      }
    });
    this.disconnects.set(walletId, disconnecting);
    return disconnecting;
  }

  private async disconnectWallet(walletId: string): Promise<void> {
    const connector = this.connectionOf(walletId)?.connector;
    if (!connector) {
      return;
    }
    try {
      await withTimeout(connector.disconnect(), DISCONNECT_TIMEOUT_MS);
    } catch (error) {
      console.warn('[wallet] disconnect-failed', { walletId, error });
      await this.registry?.dropConnection(walletId);
      return;
    }
    removeConnection(this.config, connector.uid);
  }

  private activeConnection(): Connection {
    const walletId = this.options.getActiveWalletId();
    const connection = walletId === undefined ? undefined : this.connectionOf(walletId);
    if (!connection) {
      throw new ConnectorNotConnectedError();
    }
    return connection;
  }

  private connectionOf(walletId: string): Connection | undefined {
    for (const connection of this.config.state.connections.values()) {
      if (walletIdForUid(connection.connector.uid) === walletId) {
        return connection;
      }
    }
    return undefined;
  }

  private emitSummaries() {
    const next: WalletConnectionSummary[] = [];
    for (const { accounts, chainId, connector } of this.config.state.connections.values()) {
      const walletId = walletIdForUid(connector.uid);
      if (walletId !== undefined && !this.isHidden(connector.uid)) {
        next.push({
          walletId,
          accounts,
          networkChainId: chainId,
          chainId: this.chainIds.get(chainId) ?? null,
          providedByEnvironment: this.registry?.isProvidedByEnvironment(walletId) ?? false,
        });
      }
    }
    if (!isEqual(next, this.summaries)) {
      this.summaries = next;
      this.options.onConnectionsChanged(next);
    }
  }

  private isHidden(uid: string): boolean {
    if (this.discarding.has(uid)) {
      return true;
    }
    for (const attempt of this.attempts) {
      if (
        attempt.connector?.uid === uid &&
        attempt.connectCalled &&
        !this.isAttached(attempt) &&
        !this.hasNewerSuccess(attempt)
      ) {
        return true;
      }
    }
    return false;
  }
}

function attemptKind(behaviour: PlatformBehaviour | undefined): AttemptKind {
  switch (behaviour?.connect) {
    case 'popup':
      return 'popup';
    case 'qr':
    case 'app-link':
      return 'walletconnect';
    default:
      return 'injected';
  }
}

function uriStage(behaviour: PlatformBehaviour | undefined, uri: string): ConnectStage | undefined {
  switch (behaviour?.connect) {
    case 'qr':
      return behaviour.webLink
        ? { stage: 'qr', uri, webLink: formatAppLink(behaviour.webLink, uri) }
        : { stage: 'qr', uri };
    case 'app-link':
      return { stage: 'app-link', uri, link: formatAppLink(behaviour.appLink, uri) };
    default:
      return undefined;
  }
}

function loadFailure(error: unknown): ConnectStage {
  if (error instanceof StepTimeoutError) {
    return { stage: 'error', error: 'load-failed' };
  }
  const { detail } = toWalletError(error);
  return detail === undefined
    ? { stage: 'error', error: 'load-failed' }
    : { stage: 'error', error: 'load-failed', detail };
}

function logReconnectResult(walletId: string, result: ReconnectResult) {
  if (result === 'none') {
    console.warn('[wallet] reconnect-none', { walletId });
  } else if (result === 'timeout') {
    console.warn('[wallet] reconnect-timeout', { walletId });
  }
}

function createReconnectRun(from: AutoConnect): ReconnectRun {
  let end = () => {};
  const ended = new Promise<void>(resolve => {
    end = resolve;
  });
  const run: ReconnectRun = {
    from,
    ended,
    stopped: false,
    stop() {
      run.stopped = true;
      end();
    },
  };
  return run;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new StepTimeoutError(`Timed out after ${timeoutMs} ms`)),
      timeoutMs
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function settlesWithin(promise: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    const settled = () => {
      clearTimeout(timer);
      resolve(true);
    };
    promise.then(settled, settled);
  });
}
