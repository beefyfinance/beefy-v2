import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { css } from '#styles/css';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import { selectWalletPlatform } from '../../features/data/selectors/wallet.ts';
import { useAppSelector } from '../../features/data/store/hooks.ts';
import { AlertInfo } from '../Alerts/Alerts.tsx';
import { WalletStateBody } from './WalletStateBody.tsx';
import { StepContent, UseDifferentWalletButton } from './WalletStepLayout.tsx';
import { Actions } from './wallet-step-styles.ts';

export type WalletWaitStepProps = {
  wallet: WalletRef;
};

export const WalletLoadingStep = memo(function WalletLoadingStep({ wallet }: WalletWaitStepProps) {
  const { t } = useTranslation();

  return (
    <StepContent>
      <WalletStateBody
        icon={wallet.icon}
        state="waiting"
        title={t('WalletModal-Loading', { wallet: wallet.name })}
        body={t('WalletModal-Loading-Body')}
        status={true}
      />
      <Actions>
        <UseDifferentWalletButton />
      </Actions>
    </StepContent>
  );
});

export const WalletApproveStep = memo(function WalletApproveStep({ wallet }: WalletWaitStepProps) {
  const { t } = useTranslation();
  const platform = useAppSelector(selectWalletPlatform);

  return (
    <StepContent>
      <WalletStateBody
        icon={wallet.icon}
        state="waiting"
        title={t('WalletModal-Connecting', { wallet: wallet.name })}
        body={t(`WalletModal-Connecting-Body-${platform}`, { wallet: wallet.name })}
        status={true}
      >
        {platform === 'desktop' && (
          <AlertInfo css={hintCss}>
            {t('WalletModal-Connecting-Hint', { wallet: wallet.name })}
          </AlertInfo>
        )}
      </WalletStateBody>
      <Actions>
        <UseDifferentWalletButton />
      </Actions>
    </StepContent>
  );
});

export const WalletPopupStep = memo(function WalletPopupStep({ wallet }: WalletWaitStepProps) {
  const { t } = useTranslation();
  const platform = useAppSelector(selectWalletPlatform);

  return (
    <StepContent>
      <WalletStateBody
        icon={wallet.icon}
        state="waiting"
        title={t('WalletModal-Popup')}
        body={t(`WalletModal-Popup-Body-${platform}`)}
        status={true}
      >
        <AlertInfo css={hintCss}>{t('WalletModal-Popup-Hint')}</AlertInfo>
      </WalletStateBody>
      <Actions>
        <UseDifferentWalletButton />
      </Actions>
    </StepContent>
  );
});

const hintCss = css.raw({
  textAlign: 'left',
});
