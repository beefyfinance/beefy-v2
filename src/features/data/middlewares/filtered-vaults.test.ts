// @vitest-environment happy-dom
import type { Address } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recalculateFilteredVaultsAction } from '../actions/filtered-vaults.ts';
import { fetchPlatforms } from '../actions/platforms.ts';
import type { WalletConnectionSummary } from '../apis/wallet/connection-types.ts';
import type { LoaderStateFulfilled } from '../reducers/data-loader-types.ts';
import { walletConnectionsChanged, walletOptionsChanged } from '../reducers/wallet/wallet.ts';
import type { BeefyState } from '../store/types.ts';
import { addFilteredVaultsListeners } from './filtered-vaults.ts';
import type { ListenerTestStore } from './listener-store.test-helper.ts';
import { createListenerTestStore } from './listener-store.test-helper.ts';

const ALICE: Address = '0xaaaa00000000000000000000000000000000000a';
const BOB: Address = '0xbbbb00000000000000000000000000000000000b';
const METAMASK = 'eip6963:io.metamask';

const FULFILLED: LoaderStateFulfilled = {
  status: 'fulfilled',
  error: null,
  lastDispatched: { timestamp: 1, requestId: 'fixture' },
  lastFulfilled: { timestamp: 1, requestId: 'fixture' },
  lastRejected: undefined,
};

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

function withConfigLoaded(state: BeefyState): BeefyState {
  return {
    ...state,
    ui: {
      ...state.ui,
      dataLoader: {
        ...state.ui.dataLoader,
        global: {
          ...state.ui.dataLoader.global,
          chainConfig: FULFILLED,
          vaults: FULFILLED,
          promos: FULFILLED,
          platforms: FULFILLED,
          curators: FULFILLED,
        },
      },
    },
  };
}

let app: ListenerTestStore;

function connect(account: Address, chainId?: 'ethereum' | 'bsc') {
  app.store.dispatch(walletConnectionsChanged([connection(account, chainId)]));
}

function dataChangedRecalculations() {
  return app
    .dispatched(recalculateFilteredVaultsAction.pending)
    .filter(({ meta }) => meta.arg.dataChanged === true && meta.arg.filtersChanged === undefined);
}

beforeEach(async () => {
  app = createListenerTestStore({
    listeners: [addFilteredVaultsListeners],
    prepare: withConfigLoaded,
  });
  app.store.dispatch(fetchPlatforms.fulfilled([], 'fixture', undefined));
  app.store.dispatch(
    walletOptionsChanged({
      status: 'ready',
      platform: 'desktop',
      list: [
        {
          id: METAMASK,
          name: 'MetaMask',
          icon: 'metamask.svg',
          connect: 'external',
          installed: true,
          install: [],
          providedByEnvironment: true,
        },
      ],
    })
  );
  await vi.waitFor(() =>
    expect(app.dispatched(recalculateFilteredVaultsAction.fulfilled).length).toBeGreaterThan(0)
  );
  app.actions.length = 0;
});

describe('filtered vaults on an address change', () => {
  it('are recalculated when a wallet connects and when switching accounts', async () => {
    connect(ALICE);
    await vi.waitFor(() => expect(dataChangedRecalculations()).toHaveLength(1));

    connect(BOB);
    await vi.waitFor(() => expect(dataChangedRecalculations()).toHaveLength(2));
  });

  it('are not recalculated on a chain change with the same address', async () => {
    connect(ALICE);
    await vi.waitFor(() => expect(dataChangedRecalculations()).toHaveLength(1));

    connect(ALICE, 'bsc');
    await new Promise(resolve => setTimeout(resolve, 80));

    expect(dataChangedRecalculations()).toHaveLength(1);
  });
});
