import type { CreateConnectorFn } from '@wagmi/core';
import { getAppMetadata } from '../app-metadata.ts';

export async function loadCoinbaseWalletConnector(): Promise<CreateConnectorFn> {
  const [{ coinbaseWallet }] = await Promise.all([
    import('@wagmi/connectors/coinbaseWallet'),
    import('@coinbase/wallet-sdk'),
  ]);
  const { name, icon } = getAppMetadata();
  return coinbaseWallet({ appName: name, appLogoUrl: icon });
}
