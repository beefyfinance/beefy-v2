import type {
  AutoConnect,
  ReconnectStatus,
  WalletConnectionSummary,
  WalletErrorKind,
} from '../../apis/wallet/connection-types.ts';
import type { PlatformKind } from '../../apis/wallet/platform.ts';
import type { WalletOption } from '../../apis/wallet/registry-types.ts';
import type { ChainEntity } from '../../entities/chain.ts';

export type WalletRef = { id: string; name: string; icon: string };

export type WalletState = {
  address: string | undefined;
  hideBalance: boolean;
  autoConnect: AutoConnect;
  connections: WalletConnectionSummary[];
  active: {
    walletId: string;
    address: string;
    networkChainId: number;
    chainId: ChainEntity['id'] | null;
  } | null;
  reconnect: ReconnectStatus;
  options: {
    status: 'loading' | 'ready' | 'failed';
    list: WalletOption[];
    platform: PlatformKind;
  };
  modal:
    | { step: 'closed' }
    | { step: 'list'; rejected?: WalletRef }
    | { step: 'loading'; requestId: string; wallet: WalletRef }
    | { step: 'connecting'; requestId: string; wallet: WalletRef }
    | { step: 'qr'; requestId: string; wallet: WalletRef; uri: string; webLink?: string }
    | { step: 'app-link'; requestId: string; wallet: WalletRef; uri: string; link: string }
    | {
        step: 'error';
        requestId: string;
        wallet: WalletRef;
        error: WalletErrorKind;
        detail?: string;
      }
    | {
        step: 'switch-chain-error';
        wallet: WalletRef;
        chainId: ChainEntity['id'];
        error: WalletErrorKind;
        detail?: string;
      };
};
