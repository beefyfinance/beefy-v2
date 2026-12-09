import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import { selectWalletPlatform } from '../../features/data/selectors/wallet.ts';
import { useAppSelector } from '../../features/data/store/hooks.ts';
import { WalletHint } from './WalletHint.tsx';
import { WalletStateBody } from './WalletStateBody.tsx';
import { UseDifferentWalletButton } from './WalletStepLayout.tsx';
import { Actions, StepContent } from './wallet-step-styles.ts';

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
          <WalletHint>{t('WalletModal-Connecting-Hint', { wallet: wallet.name })}</WalletHint>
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
        <WalletHint>{t('WalletModal-Popup-Hint')}</WalletHint>
      </WalletStateBody>
      <Actions>
        <UseDifferentWalletButton />
      </Actions>
    </StepContent>
  );
});
