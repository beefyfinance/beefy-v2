import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { walletConnectTo } from '../../features/data/actions/wallet.ts';
import type { WalletErrorKind } from '../../features/data/apis/wallet/connection-types.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import { useAppDispatch } from '../../features/data/store/hooks.ts';
import Refresh from '../../images/icons/mui/Refresh.svg?react';
import { WalletMessage } from './WalletMessage.tsx';
import { WalletStateBody, type WalletStateIcon } from './WalletStateBody.tsx';
import { UseDifferentWalletButton } from './WalletStepLayout.tsx';
import { ActionButton, Actions, StepContent } from './wallet-step-styles.ts';
import { anyWalletKey } from './wallet-strings.ts';

export type WalletErrorStepProps = {
  wallet: WalletRef;
  option: WalletOption | undefined;
  error: WalletErrorKind;
  detail: string | undefined;
};

export const WalletErrorStep = memo(function WalletErrorStep({
  wallet,
  option,
  error,
  detail,
}: WalletErrorStepProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const anyWallet = option?.anyWallet;
  const params = { wallet: wallet.name };
  const key = `WalletModal-Error-${errorKey(error, option)}`;

  const handleRetry = useCallback(() => {
    dispatch(walletConnectTo({ walletId: wallet.id }));
  }, [dispatch, wallet.id]);

  const handleReload = useCallback(() => {
    window.location.reload();
  }, []);

  return (
    <StepContent>
      <WalletStateBody
        icon={wallet.icon}
        state={errorIcon(error)}
        title={t(anyWalletKey(key, anyWallet), params)}
        body={t(anyWalletKey(`${key}-Body`, anyWallet), params)}
      >
        <WalletMessage detail={detail} open={true} />
      </WalletStateBody>
      <Actions>
        <ActionButton type="button" variant="cta" fullWidth={true} onClick={handleRetry}>
          <Refresh aria-hidden={true} />
          {t(error === 'expired' ? `${key}-Action` : 'WalletModal-TryAgain')}
        </ActionButton>
        {error === 'load-failed' && (
          <ActionButton type="button" fullWidth={true} onClick={handleReload}>
            {t('WalletModal-Reload')}
          </ActionButton>
        )}
        <UseDifferentWalletButton />
      </Actions>
    </StepContent>
  );
});

function errorKey(error: WalletErrorKind, option: WalletOption | undefined): string {
  switch (error) {
    case 'expired':
      return option?.connect === 'app-link' ? 'expired-app-link' : 'expired-qr';
    case 'unsupported':
      return 'unknown';
    default:
      return error;
  }
}

function errorIcon(error: WalletErrorKind): WalletStateIcon {
  switch (error) {
    case 'pending-request':
      return 'warning';
    case 'expired':
      return 'expired';
    default:
      return 'error';
  }
}
