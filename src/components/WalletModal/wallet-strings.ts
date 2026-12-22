export function anyWalletKey(key: string, anyWallet: boolean | undefined): string | string[] {
  return anyWallet ? [`${key}-any`, key] : key;
}
