import { getWalletConnectionApi } from '../apis/instances.ts';
import {
  AUTO_CONNECT_STORAGE_KEY,
  parseAutoConnect,
  readAutoConnect,
} from '../apis/wallet/auto-connect-storage.ts';
import type { WalletErrorKind } from '../apis/wallet/connection-types.ts';
import { isUserRejection, toWalletError } from '../apis/wallet/wallet-errors.ts';
import type { ChainEntity } from '../entities/chain.ts';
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
} from '../reducers/wallet/wallet.ts';
import type { WalletState } from '../reducers/wallet/wallet-types.ts';
import { selectAllChains } from '../selectors/chains.ts';
import { selectWalletModal } from '../selectors/wallet.ts';
import type { BeefyState } from '../store/types.ts';
import { createAppAsyncThunk } from '../utils/store-utils.ts';

export const initWallet = createAppAsyncThunk(
  'wallet/initWallet',
  async (_, { getState, dispatch }) => {
    dispatch(walletAutoConnectLoaded(readAutoConnect()));
    window.addEventListener('storage', event => {
      if (event.key === AUTO_CONNECT_STORAGE_KEY) {
        dispatch(walletAutoConnectLoaded(parseAutoConnect(event.newValue)));
      }
    });

    await getWalletConnectionApi({
      chains: selectAllChains(getState()),
      getActiveWalletId: () => activeWalletId(getState()),
      getAutoConnect: () => getState().user.wallet.autoConnect,
      onConnectionsChanged: connections => dispatch(walletConnectionsChanged(connections)),
      onOptionsChanged: (status, list, platform) =>
        dispatch(walletOptionsChanged({ status, list, platform })),
      onConnectProgress: (requestId, stage) =>
        dispatch(walletConnectProgress({ requestId, stage })),
      onReconnectStatus: status => dispatch(walletReconnectStatus(status)),
      onReconnectFallback: from => dispatch(walletReconnectFallback({ from })),
      onPendingConnectRestored: walletId => dispatch(walletPendingConnectRestored(walletId)),
    });
  }
);

export const tryToAutoReconnect = createAppAsyncThunk('wallet/tryToAutoReconnect', async () => {
  const api = await getWalletConnectionApi();
  await api.reconnect();
});

export const askForWalletConnection = createAppAsyncThunk(
  'wallet/askForWalletConnection',
  async (_, { dispatch }) => {
    dispatch(walletModalOpened());
  }
);

export const walletConnectTo = createAppAsyncThunk<
  void,
  { walletId: string },
  { rejectValue: 'unknown' }
>(
  'wallet/walletConnectTo',
  async ({ walletId }, { requestId, rejectWithValue }) => {
    const api = await getWalletConnectionApi();
    try {
      api.connect(walletId, requestId);
    } catch {
      return rejectWithValue('unknown');
    }
  },
  {
    condition: ({ walletId }, { getState }) => {
      const state = getState();
      const { step } = selectWalletModal(state);
      return (
        step !== 'loading' &&
        step !== 'connecting' &&
        state.user.wallet.options.list.some(({ id }) => id === walletId)
      );
    },
  }
);

export const walletModalClose = createAppAsyncThunk(
  'wallet/walletModalClose',
  async (_, { getState, dispatch }) => {
    try {
      await cancelModalRequest(selectWalletModal(getState()));
    } finally {
      dispatch(walletModalClosed());
    }
  }
);

export const walletModalBack = createAppAsyncThunk(
  'wallet/walletModalBack',
  async (_, { getState, dispatch }) => {
    try {
      await cancelModalRequest(selectWalletModal(getState()));
    } finally {
      dispatch(walletModalBackToList());
    }
  }
);

export const askForNetworkChange = createAppAsyncThunk<
  void,
  { chainId: ChainEntity['id'] },
  { rejectValue: { error: WalletErrorKind; detail?: string } }
>('wallet/askForNetworkChange', async ({ chainId }, { rejectWithValue }) => {
  const api = await getWalletConnectionApi();
  try {
    await api.switchChain(chainId);
  } catch (error) {
    if (isUserRejection(error)) {
      throw error;
    }
    return rejectWithValue(toWalletError(error));
  }
});

export const doDisconnectWallet = createAppAsyncThunk(
  'wallet/doDisconnectWallet',
  async (_, { getState, dispatch }) => {
    const walletId = activeWalletId(getState());
    dispatch(walletDisconnected());
    if (walletId !== undefined) {
      const api = await getWalletConnectionApi();
      await api.disconnect(walletId);
    }
  }
);

function activeWalletId(state: BeefyState): string | undefined {
  return state.user.wallet.active?.walletId;
}

async function cancelModalRequest(modal: WalletState['modal']) {
  if (
    modal.step !== 'loading' &&
    modal.step !== 'connecting' &&
    modal.step !== 'qr' &&
    modal.step !== 'app-link'
  ) {
    return;
  }
  const api = await getWalletConnectionApi();
  api.cancel(modal.requestId);
}
