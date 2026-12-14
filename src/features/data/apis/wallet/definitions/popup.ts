import baseAccountIcon from '../../../../../images/wallets/base-account.svg';
import coinbaseWalletIcon from '../../../../../images/wallets/coinbase-wallet.svg';
import { loadBaseAccountConnector } from '../connectors/base-account.ts';
import { loadCoinbaseWalletConnector } from '../connectors/coinbase-wallet.ts';
import type { WalletDefinition } from '../registry-types.ts';
import { hasBaseAccountSession, hasCoinbaseWalletSession } from '../session-check.ts';

type PopupWallet = Omit<WalletDefinition, 'platforms'>;

function popupWallet(wallet: PopupWallet): WalletDefinition {
  return {
    ...wallet,
    platforms: { desktop: { connect: 'popup' }, mobile: { connect: 'popup' } },
  };
}

export const COINBASE_WALLET = popupWallet({
  id: 'coinbaseWallet',
  name: 'Coinbase Wallet',
  icon: coinbaseWalletIcon,
  rdns: 'com.coinbase.wallet',
  loadConnector: loadCoinbaseWalletConnector,
  hasStoredSession: hasCoinbaseWalletSession,
});

export const BASE_ACCOUNT = popupWallet({
  id: 'baseAccount',
  name: 'Base Account',
  icon: baseAccountIcon,
  rdns: 'app.base.account',
  loadConnector: loadBaseAccountConnector,
  hasStoredSession: hasBaseAccountSession,
});
