import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import ExternalLinkIcon from '../../images/icons/external-link.svg?react';
import { TapTarget } from './wallet-step-styles.ts';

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
    <Footer>
      <span>{t('WalletModal-DontHave', { wallet: option.name })}</span>
      <FooterLink href={install.url} target="_blank" rel="noopener noreferrer">
        <TapTarget aria-hidden="true" />
        {t(`WalletModal-GetOn-${install.store}`)}
        <ExternalLinkIcon aria-hidden={true} />
      </FooterLink>
    </Footer>
  );
});

const Footer = styled('div', {
  base: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px 8px',
    flexShrink: 0,
    padding: '16px 24px',
    borderTopWidth: '1px',
    borderTopStyle: 'solid',
    borderTopColor: 'background.content.light',
    textStyle: 'body.md',
    color: 'text.dark',
    backgroundColor: 'background.content.darkest',
  },
});

const FooterLink = styled('a', {
  base: {
    _focusVisible: {
      outline: 'solid 2px',
      outlineColor: 'green.40',
      outlineOffset: '2px',
    },
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    textStyle: 'body.md.medium',
    color: 'text.middle',
    textDecoration: 'none',
    _hover: {
      color: 'text.light',
    },
    '& svg': {
      width: '14px',
      height: '14px',
    },
  },
});
