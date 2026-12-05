import type { UnknownAction } from '@reduxjs/toolkit';
import { fetchAllBalanceAction } from '../actions/balance.ts';
import { transactClearInput, transactSetSuccessClosed } from '../actions/transact.ts';
import { stepperReset } from '../actions/wallet/stepper.ts';
import { createWalletActionResetAction } from '../actions/wallet/wallet-action.ts';
import { tryToAutoReconnect } from '../actions/wallet.ts';
import { writeAutoConnect } from '../apis/wallet/auto-connect-storage.ts';
import { walletAllowancesReset } from '../reducers/wallet/wallet.ts';
import { selectAllChainIds } from '../selectors/chains.ts';
import { selectHasWalletInitialized } from '../selectors/data-loader/wallet.ts';
import { selectWalletAddress } from '../selectors/wallet.ts';
import type { BeefyState } from '../store/types.ts';
import { startAppListening } from './listener-middleware.ts';

export function hasWalletAddressChanged(
  _action: UnknownAction,
  current: BeefyState,
  original: BeefyState
): boolean {
  return selectWalletAddress(current) !== selectWalletAddress(original);
}

function hasLostActiveConnection(current: BeefyState, original: BeefyState): boolean {
  return original.user.wallet.active !== null && current.user.wallet.active === null;
}

export function addWalletListeners() {
  // last non-null address; survives the disconnected gap so A -> undefined -> B counts as a change
  let lastWalletAddress: string | undefined;

  /**
   * When connected wallet address changes, fetch data for the new wallet address
   */
  startAppListening({
    predicate: hasWalletAddressChanged,
    effect: async (
      _action,
      { dispatch, delay, cancelActiveListeners, getState, getOriginalState }
    ) => {
      const state = getState();
      const walletAddress = selectWalletAddress(state);
      const previousAddress = selectWalletAddress(getOriginalState());
      const formAddress = previousAddress ?? lastWalletAddress;
      lastWalletAddress = walletAddress ?? previousAddress;
      if (walletAddress && formAddress && walletAddress !== formAddress) {
        // switched to a different account: form inputs/quotes were built for the old one
        dispatch(transactClearInput());
      }

      // Debounce
      cancelActiveListeners();
      await delay(50);
      // Fetch new user data if we have a new wallet address
      if (walletAddress) {
        const chains = selectAllChainIds(state);
        for (const chainId of chains) {
          dispatch(fetchAllBalanceAction({ chainId, walletAddress }));
        }
      }
    },
  });

  startAppListening({
    predicate: (action, current, original) =>
      hasWalletAddressChanged(action, current, original) ||
      hasLostActiveConnection(current, original),
    effect: (_action, { dispatch }) => {
      dispatch(walletAllowancesReset());
    },
  });

  startAppListening({
    predicate: (_action, current, original) =>
      (original.user.wallet.address !== undefined && current.user.wallet.address === undefined) ||
      hasLostActiveConnection(current, original),
    effect: (_action, { dispatch }) => {
      dispatch(createWalletActionResetAction());
      dispatch(transactSetSuccessClosed(false));
      dispatch(stepperReset());
    },
  });

  startAppListening({
    predicate: (_action, current, original) =>
      current.user.wallet.autoConnect !== original.user.wallet.autoConnect,
    effect: (_action, { getState }) => {
      writeAutoConnect(getState().user.wallet.autoConnect);
    },
  });

  startAppListening({
    predicate: (_action, current) =>
      selectHasWalletInitialized(current) && current.user.wallet._persist?.rehydrated === true,
    effect: (_action, { dispatch, unsubscribe }) => {
      unsubscribe();
      dispatch(tryToAutoReconnect());
    },
  });
}
