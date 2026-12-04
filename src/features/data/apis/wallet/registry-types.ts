import type { CreateConnectorFn } from '@wagmi/core';

export type InstallLink = { store: 'chrome' | 'app-store' | 'play-store' | 'web'; url: string };

export type ConnectMode = 'external' | 'qr' | 'app-link' | 'popup';

export type PlatformBehaviour = {
  connect: ConnectMode;
  appLink?: string;
  webLink?: string;
  install?: readonly InstallLink[];
};

export type WalletDefinition = {
  id: string;
  name: string;
  icon: string;
  rdns?: string;
  loadConnector: () => Promise<CreateConnectorFn>;
  hasStoredSession?: () => Promise<boolean>;
  platforms: Record<'desktop' | 'mobile', PlatformBehaviour>;
};

export type WalletEntry = WalletDefinition & { providedByEnvironment: boolean; installed: boolean };

export type WalletOption = {
  id: string;
  name: string;
  icon: string;
  connect: ConnectMode;
  installed: boolean;
  install: readonly InstallLink[];
  providedByEnvironment: boolean;
};
