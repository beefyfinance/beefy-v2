import type { CreateConnectorFn } from '@wagmi/core';
import { getAppMetadata } from '../app-metadata.ts';
import { walletKeyValueStorage } from '../wagmi/storage.ts';

const PROJECT_ID = 'af38b343e1be64b27c3e4a272cb453b9';

export async function loadWalletConnectConnector(walletId: string): Promise<CreateConnectorFn> {
  const [{ walletConnect }] = await Promise.all([
    import('@wagmi/connectors/walletConnect'),
    import('@walletconnect/ethereum-provider'),
  ]);
  const { name, description, url, icon } = getAppMetadata();
  return walletConnect({
    projectId: PROJECT_ID,
    customStoragePrefix: walletId,
    storage: walletKeyValueStorage(walletId),
    showQrModal: false,
    metadata: { name, description, url, icons: [icon] },
  });
}
