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

export const selectWalletPlatform = (state: BeefyState) => state.user.wallet.options.platform;

export const selectWalletOptionById = (state: BeefyState, walletId: string) =>
  state.user.wallet.options.list.find(({ id }) => id === walletId);

export const selectSavedWalletId = (state: BeefyState): string | undefined => {
  const { autoConnect } = state.user.wallet;
  return autoConnect.mode === 'wallet' ? autoConnect.walletId : undefined;
};

export const selectWalletListSections = createSelector(
  (state: BeefyState) => state.user.wallet.options.list,
  selectSavedWalletId,
  (list, savedWalletId) => {
    const lastUsed = list.find(({ id }) => id === savedWalletId);
    const rest = list.filter(option => option !== lastUsed);
    const notInstalled = rest.filter(({ installed }) => !installed);
    return {
      lastUsed,
      detected: rest.filter(({ installed }) => installed),
      other: notInstalled.filter(({ group }) => group === undefined),
      more: notInstalled.filter(({ group }) => group === 'more'),
    };
  }
);

export const selectIsWalletReconnecting = (state: BeefyState) =>
  state.user.wallet.reconnect.status === 'pending';

export const selectIsUnsupportedChain = (state: BeefyState) => {
  const { active } = state.user.wallet;
  return active !== null && active.chainId === null;
};
