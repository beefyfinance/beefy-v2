import type { UnknownAction } from '@reduxjs/toolkit';
import type { Address } from 'viem';
import { describe, expect, it } from 'vitest';
import { askForNetworkChange, initWallet, walletConnectTo } from '../../actions/wallet.ts';
import type {
  AutoConnect,
  ConnectStage,
  WalletConnectionSummary,
} from '../../apis/wallet/connection-types.ts';
import type { WalletOption } from '../../apis/wallet/registry-types.ts';
import {
  walletAutoConnectLoaded,
  walletConnectionsChanged,
  walletConnectProgress,
  walletDisconnected,
  walletModalBackToList,
  walletModalClosed,
  walletModalOpened,
  walletOptionsChanged,
  walletPendingConnectRestored,
  walletReconnectFallback,
  walletReconnectStatus,
  walletSlice,
} from './wallet.ts';
import type { WalletRef, WalletState } from './wallet-types.ts';

const ALICE: Address = '0xaaaa00000000000000000000000000000000000a';
const BOB: Address = '0xbbbb00000000000000000000000000000000000b';

const METAMASK = 'eip6963:io.metamask';
const RABBY = 'eip6963:io.rabby';
const WALLETCONNECT = 'wc:walletconnect';

const OPTIONS: WalletOption[] = [
  option(METAMASK, true),
  option(RABBY, true),
  option(WALLETCONNECT, false),
];

const ENVIRONMENT: AutoConnect = { mode: 'environment' };
const OFF: AutoConnect = { mode: 'off' };
const REQUEST = 'request-1';
const OTHER_REQUEST = 'request-2';

function option(id: string, providedByEnvironment: boolean): WalletOption {
  return {
    id,
    name: `${id} name`,
    icon: `${id}.svg`,
    connect: providedByEnvironment ? 'external' : 'qr',
    installed: providedByEnvironment,
    providedByEnvironment,
  };
}

function ref(id: string): WalletRef {
  return { id, name: `${id} name`, icon: `${id}.svg` };
}

function saved(walletId: string): AutoConnect {
  return { mode: 'wallet', walletId };
}

function connection(
  walletId: string,
  account: Address | null = ALICE,
  overrides: Partial<WalletConnectionSummary> = {}
): WalletConnectionSummary {
  return {
    walletId,
    accounts: account ? [account] : [],
    networkChainId: 1,
    chainId: 'ethereum',
    providedByEnvironment: walletId.startsWith('eip6963:'),
    ...overrides,
  };
}

function reduce(actions: UnknownAction[], from?: WalletState): WalletState {
  return actions.reduce<WalletState>(
    (state, action) => walletSlice.reducer(state, action),
    from ?? walletSlice.reducer(undefined, { type: '@@test/init' })
  );
}

const ready = walletOptionsChanged({ status: 'ready', list: OPTIONS, platform: 'desktop' });
const reconnecting = walletReconnectStatus({ status: 'pending' });
const reconnected = walletReconnectStatus({ status: 'idle' });

function connectPending(walletId: string, requestId = REQUEST) {
  return walletConnectTo.pending(requestId, { walletId });
}

function progress(stage: ConnectStage, requestId = REQUEST) {
  return walletConnectProgress({ requestId, stage });
}

describe('initial state', () => {
  it('starts in environment mode with nothing connected and the modal closed', () => {
    expect(reduce([])).toStrictEqual({
      address: undefined,
      hideBalance: false,
      autoConnect: ENVIRONMENT,
      connections: [],
      active: null,
      reconnect: { status: 'idle' },
      options: { status: 'loading', list: [], platform: 'desktop' },
      modal: { step: 'closed' },
    });
  });
});

describe('active connection', () => {
  it('is recomputed when the connections change', () => {
    const state = reduce([ready, reconnecting, walletConnectionsChanged([connection(METAMASK)])]);
    expect(state.active).toStrictEqual({
      walletId: METAMASK,
      address: ALICE,
      networkChainId: 1,
      chainId: 'ethereum',
    });
  });

  it('is recomputed when the options change', () => {
    const connections = walletConnectionsChanged([
      connection(METAMASK, ALICE),
      connection(RABBY, ALICE),
    ]);
    const rabbyFirst = walletOptionsChanged({
      status: 'ready',
      list: [OPTIONS[1], OPTIONS[0]],
      platform: 'desktop',
    });
    const first = reduce([reconnecting, rabbyFirst, connections]);
    expect(first.active?.walletId).toBe(RABBY);
    expect(reduce([ready], first).active?.walletId).toBe(METAMASK);
  });

  it('is recomputed when autoConnect changes', () => {
    const connected = reduce([
      ready,
      walletAutoConnectLoaded(saved(WALLETCONNECT)),
      walletConnectionsChanged([connection(METAMASK, ALICE), connection(WALLETCONNECT, BOB)]),
    ]);
    expect(connected.active?.walletId).toBe(WALLETCONNECT);
    expect(reduce([walletAutoConnectLoaded(OFF)], connected).active).toBeNull();
  });

  it('stores the reconnect status', () => {
    const pending = reduce([
      ready,
      walletReconnectStatus({ status: 'pending', walletId: WALLETCONNECT }),
      walletAutoConnectLoaded(saved(WALLETCONNECT)),
      walletConnectionsChanged([connection(WALLETCONNECT)]),
    ]);
    expect(pending.reconnect).toStrictEqual({ status: 'pending', walletId: WALLETCONNECT });
    expect(pending.active?.walletId).toBe(WALLETCONNECT);
  });

  it('ignores connections without accounts and connections that are not eligible', () => {
    const state = reduce([
      ready,
      walletAutoConnectLoaded(saved(METAMASK)),
      walletConnectionsChanged([connection(METAMASK, null), connection(RABBY)]),
    ]);
    expect(state.active).toBeNull();
    expect(state.connections).toHaveLength(2);
  });

  it('prefers the connection whose account is the persisted address', () => {
    const state = reduce(
      [
        ready,
        reconnecting,
        walletConnectionsChanged([connection(METAMASK, ALICE), connection(RABBY, BOB)]),
      ],
      { ...reduce([]), address: BOB }
    );
    expect(state.active?.walletId).toBe(RABBY);
  });

  it('waits for the persisted address when another connection arrives first, and saves its wallet', () => {
    const waiting = reduce(
      [ready, reconnecting, walletConnectionsChanged([connection(METAMASK, ALICE)])],
      { ...reduce([]), address: BOB }
    );
    expect(waiting.active).toBeNull();
    expect(waiting.address).toBe(BOB);

    const state = reduce(
      [
        walletConnectionsChanged([connection(METAMASK, ALICE), connection(RABBY, BOB)]),
        reconnected,
      ],
      waiting
    );
    expect(state.active?.walletId).toBe(RABBY);
    expect(state.address).toBe(BOB);
    expect(state.autoConnect).toStrictEqual(saved(RABBY));
  });

  it('activates and saves another connection once the reconnect is idle without the persisted address', () => {
    const waiting = reduce(
      [ready, reconnecting, walletConnectionsChanged([connection(METAMASK, ALICE)])],
      { ...reduce([]), address: BOB }
    );

    const state = reduce([reconnected], waiting);
    expect(state.active?.walletId).toBe(METAMASK);
    expect(state.address).toBe(ALICE);
    expect(state.autoConnect).toStrictEqual(saved(METAMASK));
  });

  it('gives chainId null for an unsupported chain', () => {
    const state = reduce([
      ready,
      walletConnectionsChanged([
        connection(METAMASK, ALICE, { networkChainId: 999, chainId: null }),
      ]),
    ]);
    expect(state.active).toStrictEqual({
      walletId: METAMASK,
      address: ALICE,
      networkChainId: 999,
      chainId: null,
    });
  });

  it('keeps the same object when a recompute gives an equal connection', () => {
    const state = reduce([ready, walletConnectionsChanged([connection(METAMASK)])]);
    expect(reduce([ready], state).active).toBe(state.active);
  });
});

describe('auto-connect transitions', () => {
  it('saves an environment wallet once the reconnect is idle', () => {
    const pending = reduce([ready, reconnecting, walletConnectionsChanged([connection(METAMASK)])]);
    expect(pending.autoConnect).toStrictEqual(ENVIRONMENT);
    expect(reduce([reconnected], pending).autoConnect).toStrictEqual(saved(METAMASK));
  });

  it('saves an environment wallet that connects while no reconnect runs', () => {
    const state = reduce([ready, walletConnectionsChanged([connection(METAMASK)])]);
    expect(state.autoConnect).toStrictEqual(saved(METAMASK));
  });

  it('saves the wallet of a user connect that succeeds', () => {
    const state = reduce([
      ready,
      walletConnectionsChanged([connection(METAMASK, ALICE), connection(WALLETCONNECT, BOB)]),
      walletModalOpened(),
      connectPending(WALLETCONNECT),
      progress({ stage: 'success' }),
    ]);
    expect(state.autoConnect).toStrictEqual(saved(WALLETCONNECT));
    expect(state.active?.walletId).toBe(WALLETCONNECT);
    expect(state.address).toBe(BOB);
  });

  it('saves the wallet whose pending connect was restored', () => {
    const state = reduce([
      ready,
      reconnecting,
      walletConnectionsChanged([connection(WALLETCONNECT, BOB)]),
      walletPendingConnectRestored(WALLETCONNECT),
    ]);
    expect(state.autoConnect).toStrictEqual(saved(WALLETCONNECT));
    expect(state.active?.walletId).toBe(WALLETCONNECT);
  });

  it('turns auto-connect off on disconnect', () => {
    const state = reduce([
      ready,
      walletConnectionsChanged([connection(METAMASK)]),
      walletDisconnected(),
    ]);
    expect(state.autoConnect).toStrictEqual(OFF);
    expect(state.active).toBeNull();
  });

  it('falls back to environment when autoConnect still equals the reconnect start value', () => {
    const state = reduce([
      ready,
      reconnecting,
      walletAutoConnectLoaded(saved(WALLETCONNECT)),
      walletReconnectFallback({ from: saved(WALLETCONNECT) }),
    ]);
    expect(state.autoConnect).toStrictEqual(ENVIRONMENT);
  });

  it('ignores a fallback once autoConnect has changed', () => {
    const state = reduce([
      ready,
      reconnecting,
      walletAutoConnectLoaded(OFF),
      walletReconnectFallback({ from: saved(WALLETCONNECT) }),
    ]);
    expect(state.autoConnect).toStrictEqual(OFF);
  });

  it('recomputes the active connection after a fallback, and saves it when idle', () => {
    const waiting = reduce([
      ready,
      walletAutoConnectLoaded(saved(WALLETCONNECT)),
      walletConnectionsChanged([connection(METAMASK)]),
    ]);
    expect(waiting.active).toBeNull();
    const state = reduce([walletReconnectFallback({ from: saved(WALLETCONNECT) })], waiting);
    expect(state.active?.walletId).toBe(METAMASK);
    expect(state.autoConnect).toStrictEqual(saved(METAMASK));
  });

  it('keeps the same autoConnect object when nothing changes it', () => {
    const state = reduce([walletAutoConnectLoaded(saved(WALLETCONNECT))]);
    const reloaded = reduce([walletAutoConnectLoaded(saved(WALLETCONNECT)), ready], state);
    expect(reloaded.autoConnect).toBe(state.autoConnect);
  });
});

describe('address', () => {
  it('is set while a connection is active, and follows its account', () => {
    const connected = reduce([ready, walletConnectionsChanged([connection(METAMASK, ALICE)])]);
    expect(connected.address).toBe(ALICE);
    expect(reduce([walletConnectionsChanged([connection(METAMASK, BOB)])], connected).address).toBe(
      BOB
    );
  });

  it('is cleared when the active connection is lost', () => {
    const connected = reduce([ready, walletConnectionsChanged([connection(METAMASK)])]);
    expect(reduce([walletConnectionsChanged([])], connected).address).toBeUndefined();
  });

  it('stays known while nothing has been active', () => {
    const state = reduce([ready, walletConnectionsChanged([]), reconnected], {
      ...reduce([]),
      address: BOB,
    });
    expect(state.address).toBe(BOB);
  });

  it('is cleared by walletDisconnected, even with no active connection', () => {
    const state = reduce([walletDisconnected()], { ...reduce([ready]), address: BOB });
    expect(state.active).toBeNull();
    expect(state.address).toBeUndefined();
  });

  it('is cleared by walletDisconnected while auto-connect is already off', () => {
    const state = reduce([walletDisconnected()], {
      ...reduce([ready]),
      autoConnect: OFF,
      address: BOB,
    });
    expect(state.address).toBeUndefined();
  });

  it('is cleared when off is loaded with nothing active', () => {
    const known = {
      ...reduce([ready, walletAutoConnectLoaded(saved(WALLETCONNECT))]),
      address: BOB,
    };
    const state = reduce([walletAutoConnectLoaded(OFF)], known);
    expect(state.autoConnect).toStrictEqual(OFF);
    expect(state.address).toBeUndefined();
  });

  it('is cleared when off is loaded while a connection is active', () => {
    const connected = reduce([ready, walletConnectionsChanged([connection(METAMASK, ALICE)])]);
    const state = reduce([walletAutoConnectLoaded(OFF)], connected);
    expect(state.active).toBeNull();
    expect(state.address).toBeUndefined();
  });

  it('stays when off is loaded while auto-connect is already off', () => {
    const state = reduce([walletAutoConnectLoaded(OFF)], {
      ...reduce([ready]),
      autoConnect: OFF,
      address: BOB,
    });
    expect(state.address).toBe(BOB);
  });

  it.each([ENVIRONMENT, saved(WALLETCONNECT)])(
    'stays when $mode is loaded with nothing active',
    autoConnect => {
      const state = reduce([walletAutoConnectLoaded(autoConnect)], {
        ...reduce([ready]),
        autoConnect: OFF,
        address: BOB,
      });
      expect(state.address).toBe(BOB);
    }
  );

  it('is stored as the raw account', () => {
    const lowercase = '0xabcdef000000000000000000000000000000000a' as Address;
    const state = reduce([ready, walletConnectionsChanged([connection(METAMASK, lowercase)])]);
    expect(state.address).toBe(lowercase);
  });
});

describe('options', () => {
  it('starts loading', () => {
    expect(reduce([]).options).toStrictEqual({ status: 'loading', list: [], platform: 'desktop' });
  });

  it('becomes ready with the list and the platform', () => {
    const mobile = walletOptionsChanged({ status: 'ready', list: OPTIONS, platform: 'mobile' });
    expect(reduce([mobile]).options).toStrictEqual({
      status: 'ready',
      list: OPTIONS,
      platform: 'mobile',
    });
  });

  it('records a failure', () => {
    expect(
      reduce([walletOptionsChanged({ status: 'failed', list: [], platform: 'mobile' })]).options
    ).toStrictEqual({ status: 'failed', list: [], platform: 'mobile' });
  });

  it('fails when the wallet could not be initialised, keeping the platform', () => {
    const rejected = initWallet.rejected(new Error('chunk failed'), 'request', undefined);
    expect(reduce([rejected]).options).toStrictEqual({
      status: 'failed',
      list: [],
      platform: 'desktop',
    });
  });

  it('does not depend on the connections', () => {
    const listed = reduce([ready]);
    const connected = reduce(
      [
        walletConnectionsChanged([
          connection(METAMASK),
          connection('eip6963:com.unlisted', BOB, { providedByEnvironment: true }),
        ]),
        walletConnectionsChanged([]),
      ],
      listed
    );
    expect(connected.options).toBe(listed.options);
  });
});

describe('modal', () => {
  const opened = () => reduce([ready, walletModalOpened()]);
  const loading = () => reduce([connectPending(WALLETCONNECT)], opened());

  it('opens the list from closed', () => {
    expect(opened().modal).toStrictEqual({ step: 'list' });
  });

  it('stays on its step when opened again', () => {
    expect(reduce([walletModalOpened()], loading()).modal.step).toBe('loading');
  });

  it.each([
    { from: 'list', state: () => opened() },
    {
      from: 'list with a rejected note',
      state: () => reduce([progress({ stage: 'rejected' })], loading()),
    },
    {
      from: 'error',
      state: () => reduce([progress({ stage: 'error', error: 'unknown' })], loading()),
    },
    {
      from: 'switch-chain-error',
      state: () => ({
        ...opened(),
        modal: {
          step: 'switch-chain-error' as const,
          wallet: ref(METAMASK),
          chainId: 'bsc' as const,
          error: 'unsupported' as const,
        },
      }),
    },
  ])('moves from $from to loading with the picked wallet copied', ({ state }) => {
    expect(reduce([connectPending(WALLETCONNECT, OTHER_REQUEST)], state()).modal).toStrictEqual({
      step: 'loading',
      requestId: OTHER_REQUEST,
      wallet: ref(WALLETCONNECT),
    });
  });

  it('does not start loading while closed', () => {
    expect(reduce([ready, connectPending(WALLETCONNECT)]).modal).toStrictEqual({ step: 'closed' });
  });

  it.each<{ stage: ConnectStage; modal: WalletState['modal'] }>([
    {
      stage: { stage: 'loading' },
      modal: { step: 'loading', requestId: REQUEST, wallet: ref(WALLETCONNECT) },
    },
    {
      stage: { stage: 'connecting' },
      modal: { step: 'connecting', requestId: REQUEST, wallet: ref(WALLETCONNECT) },
    },
    {
      stage: { stage: 'qr', uri: 'wc:abc' },
      modal: { step: 'qr', requestId: REQUEST, wallet: ref(WALLETCONNECT), uri: 'wc:abc' },
    },
    {
      stage: { stage: 'qr', uri: 'wc:abc', webLink: 'https://app.example/wc?uri=wc%3Aabc' },
      modal: {
        step: 'qr',
        requestId: REQUEST,
        wallet: ref(WALLETCONNECT),
        uri: 'wc:abc',
        webLink: 'https://app.example/wc?uri=wc%3Aabc',
      },
    },
    {
      stage: { stage: 'app-link', uri: 'wc:abc', link: 'example://wc?uri=wc%3Aabc' },
      modal: {
        step: 'app-link',
        requestId: REQUEST,
        wallet: ref(WALLETCONNECT),
        uri: 'wc:abc',
        link: 'example://wc?uri=wc%3Aabc',
      },
    },
    { stage: { stage: 'success' }, modal: { step: 'closed' } },
    { stage: { stage: 'rejected' }, modal: { step: 'list', rejected: ref(WALLETCONNECT) } },
    {
      stage: { stage: 'error', error: 'expired', detail: 'Proposal expired' },
      modal: {
        step: 'error',
        requestId: REQUEST,
        wallet: ref(WALLETCONNECT),
        error: 'expired',
        detail: 'Proposal expired',
      },
    },
    {
      stage: { stage: 'error', error: 'no-accounts' },
      modal: {
        step: 'error',
        requestId: REQUEST,
        wallet: ref(WALLETCONNECT),
        error: 'no-accounts',
      },
    },
  ])('follows a $stage.stage stage of its request', ({ stage, modal }) => {
    expect(reduce([progress(stage)], loading()).modal).toStrictEqual(modal);
  });

  it.each<ConnectStage>([
    { stage: 'connecting' },
    { stage: 'qr', uri: 'wc:abc' },
    { stage: 'success' },
    { stage: 'rejected' },
    { stage: 'error', error: 'unknown' },
  ])('ignores a $stage stage of another request', stage => {
    const before = loading();
    const after = reduce([progress(stage, OTHER_REQUEST)], before);
    expect(after.modal).toBe(before.modal);
    expect(after.autoConnect).toBe(before.autoConnect);
  });

  it('ignores progress while closed', () => {
    const closed = reduce([walletModalClosed()], loading());
    const after = reduce([progress({ stage: 'success' })], closed);
    expect(after.modal).toStrictEqual({ step: 'closed' });
    expect(after.autoConnect).toStrictEqual(ENVIRONMENT);
  });

  it('moves to load-failed when getting the wallet API failed', () => {
    const rejected = walletConnectTo.rejected(new TypeError('chunk failed'), REQUEST, {
      walletId: WALLETCONNECT,
    });
    expect(reduce([rejected], loading()).modal).toStrictEqual({
      step: 'error',
      requestId: REQUEST,
      wallet: ref(WALLETCONNECT),
      error: 'load-failed',
    });
  });

  it('moves to unknown when the connect call failed', () => {
    const rejected = walletConnectTo.rejected(
      null,
      REQUEST,
      { walletId: WALLETCONNECT },
      'unknown'
    );
    expect(reduce([rejected], loading()).modal).toStrictEqual({
      step: 'error',
      requestId: REQUEST,
      wallet: ref(WALLETCONNECT),
      error: 'unknown',
    });
  });

  it('ignores a rejected connect thunk of another request', () => {
    const rejected = walletConnectTo.rejected(new TypeError('chunk failed'), OTHER_REQUEST, {
      walletId: METAMASK,
    });
    const closed = reduce([walletModalClosed()], loading());
    expect(reduce([rejected], closed).modal).toStrictEqual({ step: 'closed' });
    expect(reduce([rejected], loading()).modal.step).toBe('loading');
  });

  it('closes from any step', () => {
    expect(reduce([walletModalClosed()], loading()).modal).toStrictEqual({ step: 'closed' });
  });

  it('goes back to the list without the rejected note', () => {
    const rejected = reduce([progress({ stage: 'rejected' })], loading());
    expect(reduce([walletModalBackToList()], rejected).modal).toStrictEqual({ step: 'list' });
    expect(reduce([walletModalBackToList()], loading()).modal).toStrictEqual({ step: 'list' });
  });
});

describe('switch-chain error', () => {
  const ON_ETHEREUM = walletConnectionsChanged([connection(METAMASK)]);
  const failed = askForNetworkChange.rejected(
    null,
    REQUEST,
    { chainId: 'bsc' },
    {
      error: 'unknown',
      detail: 'Unrecognized chain ID',
    }
  );
  const errored = () => reduce([ready, ON_ETHEREUM, failed]);

  it('opens for the active wallet with the target chain', () => {
    expect(errored().modal).toStrictEqual({
      step: 'switch-chain-error',
      wallet: ref(METAMASK),
      chainId: 'bsc',
      error: 'unknown',
      detail: 'Unrecognized chain ID',
    });
  });

  it('closes once the active wallet is on the target chain', () => {
    const onBsc = walletConnectionsChanged([
      connection(METAMASK, ALICE, { networkChainId: 56, chainId: 'bsc' }),
    ]);
    expect(reduce([onBsc], errored()).modal).toStrictEqual({ step: 'closed' });
  });

  it('stays open while the active wallet is on another chain', () => {
    const onPolygon = walletConnectionsChanged([
      connection(METAMASK, ALICE, { networkChainId: 137, chainId: 'polygon' }),
    ]);
    expect(reduce([onPolygon], errored()).modal.step).toBe('switch-chain-error');
  });

  it('closes when no wallet is active', () => {
    expect(reduce([walletConnectionsChanged([])], errored()).modal).toStrictEqual({
      step: 'closed',
    });
  });
});
