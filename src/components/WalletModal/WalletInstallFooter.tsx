import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import ExternalLinkIcon from '../../images/icons/external-link.svg?react';
import { StepFooter, TapTarget, textAction } from './wallet-step-styles.ts';

export type WalletInstallFooterProps = {
  option: WalletOption | undefined;
};

export const WalletInstallFooter = memo(function WalletInstallFooter({
  option,
}: WalletInstallFooterProps) {
  const { t } = useTranslation();
  const install = option && !option.installed ? option.install[0] : undefined;

  if (!option || !install) {
    return null;
  }

  return (
    <StepFooter>
      <span>{t('WalletModal-DontHave', { wallet: option.name })}</span>
      <FooterLink href={install.url} target="_blank" rel="noopener noreferrer">
        <TapTarget aria-hidden="true" />
        {t(`WalletModal-GetOn-${install.store}`)}
        <ExternalLinkIcon aria-hidden={true} />
      </FooterLink>
    </StepFooter>
  );
});

const FooterLink = styled('a', {
  base: {
    ...textAction,
    '& svg': {
      width: '14px',
      height: '14px',
    },
  },
});
