import { createSelector } from '@reduxjs/toolkit';
import type { BeefyState } from '../store/types.ts';
import { featureFlag_walletAddressOverride } from '../utils/feature-flags.ts';
import { createBoundedSelector } from '../utils/selector-utils.ts';

// @dev on hotpath so 1 slot cache to stop featureFlag_walletAddressOverride being called
export const selectWalletAddress = createBoundedSelector(
  (state: BeefyState) => state.user.wallet.address,
  address => (address ? featureFlag_walletAddressOverride(address) : undefined)
);

export const selectIsWalletKnown = (state: BeefyState) => !!selectWalletAddress(state);

export const selectIsWalletConnected = (state: BeefyState) => state.user.wallet.active !== null;

export const selectWalletAddressOrThrow = (state: BeefyState): string => {
  const address = selectWalletAddress(state);
  if (!address) throw new Error('Wallet address not known');
  return address;
};

// TODO: remove later
export const selectWalletAddressIfKnown = selectWalletAddress;

export const selectCurrentChainId = (state: BeefyState) =>
  state.user.wallet.active?.chainId ?? null;
export const selectIsBalanceHidden = (state: BeefyState) => state.user.wallet.hideBalance;

export const selectWalletModal = (state: BeefyState) => state.user.wallet.modal;

export const selectWalletOptionsStatus = (state: BeefyState) => state.user.wallet.options.status;

export const selectSavedWalletId = (state: BeefyState): string | undefined => {
  const { autoConnect } = state.user.wallet;
  return autoConnect.mode === 'wallet' ? autoConnect.walletId : undefined;
};

export const selectWalletOptions = createSelector(
  (state: BeefyState) => state.user.wallet.options.list,
  selectSavedWalletId,
  (list, savedWalletId) => {
    const saved = list.findIndex(({ id }) => id === savedWalletId);
    return saved > 0 ? [list[saved], ...list.slice(0, saved), ...list.slice(saved + 1)] : list;
  }
);

export const selectIsWalletReconnecting = (state: BeefyState) =>
  state.user.wallet.reconnect.status === 'pending';

export const selectIsUnsupportedChain = (state: BeefyState) => {
  const { active } = state.user.wallet;
  return active !== null && active.chainId === null;
};
