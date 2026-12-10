import type { CreateConnectorFn } from '@wagmi/core';
import { getAppMetadata } from '../app-metadata.ts';

export async function loadBaseAccountConnector(): Promise<CreateConnectorFn> {
  const [{ baseAccount }] = await Promise.all([
    import('@wagmi/connectors/baseAccount'),
    import('@base-org/account'),
  ]);
  const { name, icon } = getAppMetadata();
  return baseAccount({ appName: name, appLogoUrl: icon, preference: { telemetry: false } });
}
