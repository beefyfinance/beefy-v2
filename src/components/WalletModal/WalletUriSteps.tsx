import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import { selectWalletOptions } from '../../features/data/selectors/wallet.ts';
import { useAppSelector } from '../../features/data/store/hooks.ts';
import { useCopyToClipboard } from '../../hooks/useCopyToClipboard.ts';
import { Button } from '../Button/Button.tsx';
import { buttonRecipe } from '../Button/styles.ts';
import { WalletInstallLinks } from './WalletInstallLinks.tsx';
import { WalletQrCode, WalletQrPlaceholder } from './WalletQrCode.tsx';

export type WalletQrStepProps = {
  wallet: WalletRef;
  uri: string;
  webLink: string | undefined;
};

export const WalletQrStep = memo(function WalletQrStep({
  wallet,
  uri,
  webLink,
}: WalletQrStepProps) {
  const { t } = useTranslation();

  return (
    <Body>
      <WalletQrCode uri={uri} label={t('WalletModal-Scan', { wallet: wallet.name })} />
      <Row>
        <CopyUriButton uri={uri} />
        {webLink && (
          <ButtonAnchor href={webLink} target="_blank" rel="noopener noreferrer">
            {t('WalletModal-OpenWeb', { wallet: wallet.name })}
          </ButtonAnchor>
        )}
      </Row>
      <InstallLinks walletId={wallet.id} />
    </Body>
  );
});

export type WalletAppLinkStepProps = {
  wallet: WalletRef;
  uri: string;
  link: string;
};

export const WalletAppLinkStep = memo(function WalletAppLinkStep({
  wallet,
  uri,
  link,
}: WalletAppLinkStepProps) {
  const { t } = useTranslation();

  return (
    <Body>
      <Stack>
        <ButtonAnchor href={link} variant="cta" fullWidth={true}>
          {t('WalletModal-OpenApp', { wallet: wallet.name })}
        </ButtonAnchor>
        <CopyUriButton uri={uri} fullWidth={true} />
      </Stack>
      <WalletQrCode uri={uri} label={t('WalletModal-Scan', { wallet: wallet.name })} />
      <InstallLinks walletId={wallet.id} />
    </Body>
  );
});

export const WalletPreparingUriStep = memo(function WalletPreparingUriStep() {
  return (
    <Body>
      <WalletQrPlaceholder />
    </Body>
  );
});

type CopyUriButtonProps = {
  uri: string;
  fullWidth?: boolean;
};

const CopyUriButton = memo(function CopyUriButton({ uri, fullWidth = false }: CopyUriButtonProps) {
  const { t } = useTranslation();
  const { copy, status } = useCopyToClipboard();

  const handleCopy = useCallback(() => {
    copy(uri);
  }, [copy, uri]);

  return (
    <Button type="button" onClick={handleCopy} fullWidth={fullWidth}>
      {status === 'success' ? t('Clipboard-Copied') : t('WalletModal-Copy')}
    </Button>
  );
});

type InstallLinksProps = {
  walletId: string;
};

const InstallLinks = memo(function InstallLinks({ walletId }: InstallLinksProps) {
  const option = useAppSelector(state =>
    selectWalletOptions(state).find(({ id }) => id === walletId)
  );

  return <WalletInstallLinks option={option} centered={true} />;
});

const ButtonAnchor = styled('a', buttonRecipe);

const Body = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '16px',
    flex: '1 1 auto',
    minHeight: 0,
    overflowY: 'auto',
    padding: '8px 24px 24px',
  },
});

const Row = styled('div', {
  base: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: '12px',
  },
});

const Stack = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    width: '100%',
    textAlign: 'center',
  },
});
