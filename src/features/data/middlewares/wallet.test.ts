// @vitest-environment happy-dom
import BigNumber from 'bignumber.js';
import { REHYDRATE } from 'redux-persist';
import type { Address } from 'viem';
import { getAddress } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAllBalanceAction } from '../actions/balance.ts';
import { transactClearInput, transactSetSuccessClosed } from '../actions/transact.ts';
import { stepperReset } from '../actions/wallet/stepper.ts';
import { createWalletActionResetAction } from '../actions/wallet/wallet-action.ts';
import { AUTO_CONNECT_STORAGE_KEY } from '../apis/wallet/auto-connect-storage.ts';
import type { WalletConnectionSummary } from '../apis/wallet/connection-types.ts';
import type { WalletOption } from '../apis/wallet/registry-types.ts';
import type { ChainEntity } from '../entities/chain.ts';
import {
  walletAllowancesReset,
  walletAutoConnectLoaded,
  walletConnectionsChanged,
  walletDisconnected,
  walletOptionsChanged,
} from '../reducers/wallet/wallet.ts';
import type { BeefyState } from '../store/types.ts';
import type { ListenerTestStore } from './listener-store.test-helper.ts';
import { createListenerTestStore } from './listener-store.test-helper.ts';
import { addWalletListeners } from './wallet.ts';

const ALICE: Address = '0xaaaa00000000000000000000000000000000000a';
const BOB: Address = '0xbbbb00000000000000000000000000000000000b';
const METAMASK = 'eip6963:io.metamask';
const CHAINS: ChainEntity['id'][] = ['ethereum', 'bsc'];

const OPTIONS: WalletOption[] = [
  {
    id: METAMASK,
    name: 'MetaMask',
    icon: 'metamask.svg',
    connect: 'external',
    installed: true,
    install: [],
    providedByEnvironment: true,
  },
];

const RESET_TYPE = createWalletActionResetAction().type;

function connection(
  account: Address,
  chainId: 'ethereum' | 'bsc' = 'ethereum'
): WalletConnectionSummary {
  return {
    walletId: METAMASK,
    accounts: [account],
    networkChainId: chainId === 'ethereum' ? 1 : 56,
    chainId,
    providedByEnvironment: true,
  };
}

function withChainsAndAllowances(state: BeefyState): BeefyState {
  return {
    ...state,
    entities: { ...state.entities, chains: { ...state.entities.chains, allIds: CHAINS } },
    user: {
      ...state.user,
      allowance: {
        byChainId: {
          ethereum: {
            byTokenAddress: { '0xtoken': { bySpenderAddress: { '0xspender': new BigNumber(1) } } },
          },
        },
      },
    },
  };
}

let app: ListenerTestStore;

function connect(account: Address, chainId?: 'ethereum' | 'bsc') {
  app.store.dispatch(walletConnectionsChanged([connection(account, chainId)]));
}

function resetActions() {
  return app.actions.filter(
    action =>
      action.type === RESET_TYPE ||
      stepperReset.match(action) ||
      (transactSetSuccessClosed.match(action) && action.payload === false)
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  app = createListenerTestStore({
    listeners: [addWalletListeners],
    prepare: withChainsAndAllowances,
  });
  app.store.dispatch(walletOptionsChanged({ status: 'ready', list: OPTIONS, platform: 'desktop' }));
  app.actions.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('on an address change', () => {
  it('fetches balances on every chain for the new address', async () => {
    connect(ALICE);

    await vi.waitFor(() => {
      expect(
        app.dispatched(fetchAllBalanceAction.pending).map(({ meta }) => meta.arg)
      ).toStrictEqual(CHAINS.map(chainId => ({ chainId, walletAddress: getAddress(ALICE) })));
    });
  });

  it('fetches nothing for a chain change on the same address', async () => {
    connect(ALICE);
    await vi.waitFor(() => expect(app.dispatched(fetchAllBalanceAction.pending)).toHaveLength(2));
    app.actions.length = 0;

    connect(ALICE, 'bsc');
    await new Promise(resolve => setTimeout(resolve, 80));

    expect(app.dispatched(fetchAllBalanceAction.pending)).toHaveLength(0);
  });

  it('clears the transact input when switching accounts', () => {
    connect(ALICE);
    expect(app.dispatched(transactClearInput)).toHaveLength(0);

    connect(BOB);
    expect(app.dispatched(transactClearInput)).toHaveLength(1);
  });

  it('clears the transact input when switching accounts through a disconnect', () => {
    connect(ALICE);
    app.store.dispatch(walletConnectionsChanged([]));
    connect(BOB);
    expect(app.dispatched(transactClearInput)).toHaveLength(1);
  });

  it('resets the allowances', () => {
    connect(ALICE);
    expect(app.dispatched(walletAllowancesReset)).toHaveLength(1);
    expect(app.store.getState().user.allowance.byChainId).toStrictEqual({});

    connect(BOB);
    expect(app.dispatched(walletAllowancesReset)).toHaveLength(2);
  });

  it('resets nothing else on an account switch or a chain change', () => {
    connect(ALICE);
    connect(BOB);
    connect(BOB, 'bsc');
    expect(resetActions()).toHaveLength(0);
  });
});

describe('when the active connection is lost', () => {
  beforeEach(() => {
    connect(ALICE);
    app.actions.length = 0;
  });

  it('resets the allowances', () => {
    app.store.dispatch(walletConnectionsChanged([]));
    expect(app.dispatched(walletAllowancesReset)).toHaveLength(1);
  });

  it('resets the wallet action, the transact success and the stepper', () => {
    app.store.dispatch(walletAutoConnectLoaded({ mode: 'off' }));
    expect(resetActions().map(({ type }) => type)).toStrictEqual([
      RESET_TYPE,
      transactSetSuccessClosed.type,
      stepperReset.type,
    ]);
  });
});

describe('when a known address is forgotten', () => {
  it('resets the wallet action, the transact success and the stepper', () => {
    app.store.dispatch({ type: REHYDRATE, key: 'wallet', payload: { address: ALICE } });
    expect(app.store.getState().user.wallet.active).toBeNull();
    app.actions.length = 0;

    app.store.dispatch(walletDisconnected());

    expect(resetActions().map(({ type }) => type)).toStrictEqual([
      RESET_TYPE,
      transactSetSuccessClosed.type,
      stepperReset.type,
    ]);
    expect(app.dispatched(walletAllowancesReset)).toHaveLength(1);
  });
});

describe('autoConnect storage', () => {
  it('is written when autoConnect changes', () => {
    connect(ALICE);
    expect(JSON.parse(localStorage.getItem(AUTO_CONNECT_STORAGE_KEY)!)).toStrictEqual({
      mode: 'wallet',
      walletId: METAMASK,
    });

    app.store.dispatch(walletDisconnected());
    expect(JSON.parse(localStorage.getItem(AUTO_CONNECT_STORAGE_KEY)!)).toStrictEqual({
      mode: 'off',
    });
  });

  it('is not written when autoConnect is unchanged', () => {
    app.store.dispatch(walletOptionsChanged({ status: 'ready', list: [], platform: 'desktop' }));
    app.store.dispatch(walletAutoConnectLoaded({ mode: 'environment' }));
    expect(localStorage.getItem(AUTO_CONNECT_STORAGE_KEY)).toBeNull();
  });
});
