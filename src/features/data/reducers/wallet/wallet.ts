import type { Draft, PayloadAction } from '@reduxjs/toolkit';
import { createSlice, original } from '@reduxjs/toolkit';
import { isEqual } from 'lodash-es';
import { askForNetworkChange, initWallet, walletConnectTo } from '../../actions/wallet.ts';
import type {
  AutoConnect,
  ConnectStage,
  ReconnectStatus,
  WalletConnectionSummary,
} from '../../apis/wallet/connection-types.ts';
import type { PlatformKind } from '../../apis/wallet/platform.ts';
import type { ActiveConnection, AutoConnectEvent } from '../../apis/wallet/policy.ts';
import { nextAutoConnect, selectActive } from '../../apis/wallet/policy.ts';
import type { WalletOption } from '../../apis/wallet/registry-types.ts';
import type { WalletRef, WalletState } from './wallet-types.ts';

const initialWalletState: WalletState = {
  address: undefined,
  hideBalance: false,
  autoConnect: { mode: 'environment' },
  connections: [],
  active: null,
  reconnect: { status: 'idle' },
  options: { status: 'loading', list: [], platform: 'desktop' },
  modal: { step: 'closed' },
};

const RECOMPUTED: AutoConnectEvent = { type: 'recomputed' };

export const walletSlice = createSlice({
  name: 'wallet',
  initialState: initialWalletState,
  reducers: {
    walletConnectionsChanged(sliceState, action: PayloadAction<WalletConnectionSummary[]>) {
      sliceState.connections = action.payload.map(connection => ({
        ...connection,
        accounts: [...connection.accounts],
      }));
      settle(sliceState);
    },
    walletOptionsChanged(
      sliceState,
      action: PayloadAction<{
        status: 'ready' | 'failed';
        list: WalletOption[];
        platform: PlatformKind;
      }>
    ) {
      const { status, list, platform } = action.payload;
      sliceState.options = {
        status,
        list: list.map(option => ({ ...option, install: [...option.install] })),
        platform,
      };
      settle(sliceState);
    },
    walletConnectProgress(
      sliceState,
      action: PayloadAction<{ requestId: string; stage: ConnectStage }>
    ) {
      const request = modalRequest(sliceState.modal);
      if (request?.requestId !== action.payload.requestId) {
        return;
      }
      const { requestId, wallet } = request;
      const { stage } = action.payload;
      switch (stage.stage) {
        case 'loading':
        case 'connecting':
          sliceState.modal = { step: stage.stage, requestId, wallet };
          break;
        case 'qr':
          sliceState.modal = { step: 'qr', requestId, wallet, ...withoutStage(stage) };
          break;
        case 'app-link':
          sliceState.modal = { step: 'app-link', requestId, wallet, ...withoutStage(stage) };
          break;
        case 'error':
          sliceState.modal = { step: 'error', requestId, wallet, ...withoutStage(stage) };
          break;
        case 'rejected':
          sliceState.modal = { step: 'list', rejected: wallet };
          break;
        case 'success':
          sliceState.modal = { step: 'closed' };
          settle(sliceState, { type: 'connect-succeeded', walletId: wallet.id });
          break;
      }
    },
    walletReconnectStatus(sliceState, action: PayloadAction<ReconnectStatus>) {
      sliceState.reconnect = action.payload;
      settle(sliceState);
    },
    walletReconnectFallback(sliceState, action: PayloadAction<{ from: AutoConnect }>) {
      settle(sliceState, { type: 'reconnect-fallback', from: action.payload.from });
    },
    walletPendingConnectRestored(sliceState, action: PayloadAction<string>) {
      settle(sliceState, { type: 'connect-succeeded', walletId: action.payload });
    },
    walletAutoConnectLoaded(sliceState, action: PayloadAction<AutoConnect>) {
      if (!isEqual(sliceState.autoConnect, action.payload)) {
        sliceState.autoConnect = action.payload;
      }
      settle(sliceState);
    },
    walletModalOpened(sliceState) {
      if (sliceState.modal.step === 'closed') {
        sliceState.modal = { step: 'list' };
      }
    },
    walletModalClosed(sliceState) {
      sliceState.modal = { step: 'closed' };
    },
    walletModalBackToList(sliceState) {
      sliceState.modal = { step: 'list' };
    },
    walletDisconnected(sliceState) {
      settle(sliceState, { type: 'disconnected' });
      sliceState.address = undefined;
    },
    walletAllowancesReset() {},
    setToggleHideBalance(sliceState) {
      sliceState.hideBalance = !sliceState.hideBalance;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(initWallet.rejected, sliceState => {
        sliceState.options = { status: 'failed', list: [], platform: sliceState.options.platform };
        settle(sliceState);
      })
      .addCase(walletConnectTo.pending, (sliceState, action) => {
        const { step } = sliceState.modal;
        if (step !== 'list' && step !== 'error' && step !== 'switch-chain-error') {
          return;
        }
        const wallet = walletRef(sliceState.options.list, action.meta.arg.walletId);
        if (wallet) {
          sliceState.modal = { step: 'loading', requestId: action.meta.requestId, wallet };
        }
      })
      .addCase(walletConnectTo.rejected, (sliceState, action) => {
        const request = modalRequest(sliceState.modal);
        if (request?.requestId === action.meta.requestId) {
          sliceState.modal = { step: 'error', ...request, error: action.payload ?? 'load-failed' };
        }
      })
      .addCase(askForNetworkChange.rejected, (sliceState, action) => {
        const wallet =
          sliceState.active && walletRef(sliceState.options.list, sliceState.active.walletId);
        if (action.payload && wallet) {
          sliceState.modal = {
            step: 'switch-chain-error',
            wallet,
            chainId: action.meta.arg.chainId,
            ...action.payload,
          };
        }
      });
  },
});

function settle(sliceState: Draft<WalletState>, event?: AutoConnectEvent) {
  const wasOff = original(sliceState)?.autoConnect.mode === 'off';
  const wasActive = sliceState.active !== null;
  let active = activeConnection(sliceState);
  for (const step of event ? [event, RECOMPUTED] : [RECOMPUTED]) {
    const autoConnect = nextAutoConnect(
      { autoConnect: sliceState.autoConnect, reconnect: sliceState.reconnect, active },
      step
    );
    if (autoConnect !== sliceState.autoConnect) {
      sliceState.autoConnect = autoConnect;
      active = activeConnection(sliceState);
    }
  }
  if (!isEqual(active, sliceState.active)) {
    sliceState.active = active;
  }
  if (
    sliceState.modal.step === 'switch-chain-error' &&
    (!active || active.chainId === sliceState.modal.chainId)
  ) {
    sliceState.modal = { step: 'closed' };
  }
  if (active) {
    sliceState.address = active.address;
  } else if (wasActive || (!wasOff && sliceState.autoConnect.mode === 'off')) {
    sliceState.address = undefined;
  }
}

function activeConnection(sliceState: Draft<WalletState>): ActiveConnection | null {
  return selectActive(
    sliceState.connections,
    sliceState.autoConnect,
    sliceState.options.list,
    sliceState.address
  );
}

function modalRequest(
  modal: WalletState['modal']
): { requestId: string; wallet: WalletRef } | undefined {
  return 'requestId' in modal ? { requestId: modal.requestId, wallet: modal.wallet } : undefined;
}

function walletRef(list: readonly WalletOption[], walletId: string): WalletRef | undefined {
  const option = list.find(({ id }) => id === walletId);
  return option && { id: option.id, name: option.name, icon: option.icon };
}

function withoutStage<S extends ConnectStage>({ stage: _stage, ...rest }: S): Omit<S, 'stage'> {
  return rest;
}

export const {
  walletConnectionsChanged,
  walletOptionsChanged,
  walletConnectProgress,
  walletReconnectStatus,
  walletReconnectFallback,
  walletPendingConnectRestored,
  walletAutoConnectLoaded,
  walletModalOpened,
  walletModalClosed,
  walletModalBackToList,
  walletDisconnected,
  walletAllowancesReset,
  setToggleHideBalance,
} = walletSlice.actions;
