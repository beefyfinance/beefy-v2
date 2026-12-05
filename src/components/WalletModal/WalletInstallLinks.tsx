import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';

export type WalletInstallLinksProps = {
  option: WalletOption | undefined;
  centered?: boolean;
};

export const WalletInstallLinks = memo(function WalletInstallLinks({
  option,
  centered = false,
}: WalletInstallLinksProps) {
  const { t } = useTranslation();

  if (!option || option.installed || option.install.length === 0) {
    return null;
  }

  return (
    <Links
      role="group"
      aria-label={t('WalletModal-Get', { wallet: option.name })}
      centered={centered}
    >
      {option.install.map(link => (
        <InstallLink key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">
          {t(`WalletModal-Store-${link.store}`)}
        </InstallLink>
      ))}
    </Links>
  );
});

const Links = styled('div', {
  base: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px 12px',
    padding: '4px 12px 0',
    textStyle: 'body.sm',
  },
  variants: {
    centered: {
      true: {
        justifyContent: 'center',
      },
      false: {},
    },
  },
});

const InstallLink = styled('a', {
  base: {
    color: 'text.dark',
    textDecoration: 'underline',
    _hover: {
      color: 'text.light',
    },
  },
});
