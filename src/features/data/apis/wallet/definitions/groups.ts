export const WALLET_GROUPS = [{ id: 'more', label: 'WalletModal-Group-More' }] as const;

export type WalletGroupId = (typeof WALLET_GROUPS)[number]['id'];
