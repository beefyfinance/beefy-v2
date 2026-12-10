import { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import { prefersReducedMotion } from '../../helpers/motion.ts';
import { useCopyToClipboard } from '../../hooks/useCopyToClipboard.ts';
import ExternalLinkIcon from '../../images/icons/external-link.svg?react';
import ExpandLess from '../../images/icons/mui/ExpandLess.svg?react';
import ExpandMore from '../../images/icons/mui/ExpandMore.svg?react';
import { AlertInfo } from '../Alerts/Alerts.tsx';
import { WalletQrCode, WalletQrPlaceholder } from './WalletQrCode.tsx';
import { WalletStateBody } from './WalletStateBody.tsx';
import { StepContent, StepText, StepTitle, TextButton } from './WalletStepLayout.tsx';
import { ActionAnchor, ActionButton, Actions, hintCss, StepHeading } from './wallet-step-styles.ts';
import { anyWalletKey } from './wallet-strings.ts';

export type WalletQrStepProps = {
  wallet: WalletRef;
  option: WalletOption | undefined;
  uri: string | undefined;
  webLink: string | undefined;
};

export const WalletQrStep = memo(function WalletQrStep({
  wallet,
  option,
  uri,
  webLink,
}: WalletQrStepProps) {
  const { t } = useTranslation();
  const anyWallet = option?.anyWallet;
  const webApp = option?.webApp || !!webLink;
  const params = { wallet: wallet.name };
  const openWebLabel = t('WalletModal-OpenWeb', params);

  return (
    <StepContent>
      <StepHeading>
        <StepTitle>{t(anyWalletKey('WalletModal-Scan', anyWallet), params)}</StepTitle>
        <StepText>
          {t(
            webApp ? 'WalletModal-Scan-Body-web' : anyWalletKey('WalletModal-Scan-Body', anyWallet),
            params
          )}
        </StepText>
      </StepHeading>
      {uri ? (
        <WalletQrCode uri={uri} label={t('WalletModal-QrLabel', params)} icon={wallet.icon} />
      ) : (
        <WalletQrPlaceholder />
      )}
      <Actions>
        {webLink ? (
          <ActionAnchor href={webLink} target="_blank" rel="noopener noreferrer" fullWidth={true}>
            {openWebLabel}
            <ExternalLinkIcon aria-hidden={true} />
          </ActionAnchor>
        ) : (
          webApp && (
            <ActionButton type="button" fullWidth={true} disabled={true}>
              {openWebLabel}
              <ExternalLinkIcon aria-hidden={true} />
            </ActionButton>
          )
        )}
        <CopyUriButton uri={uri} variant={webApp ? 'filter' : 'default'} />
      </Actions>
    </StepContent>
  );
});

export type WalletAppLinkStepProps = {
  wallet: WalletRef;
  option: WalletOption | undefined;
  uri: string | undefined;
  link: string | undefined;
};

export const WalletAppLinkStep = memo(function WalletAppLinkStep({
  wallet,
  option,
  uri,
  link,
}: WalletAppLinkStepProps) {
  const { t } = useTranslation();
  const anyWallet = option?.anyWallet;
  const params = { wallet: wallet.name };
  const openLabel = t(anyWalletKey('WalletModal-OpenApp', anyWallet), params);
  const contentRef = useRef<HTMLDivElement>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [opened, setOpened] = useState(false);

  const handleOpen = useCallback(() => {
    setOpened(true);
  }, []);

  const handleToggleQr = useCallback(() => {
    setQrOpen(open => !open);
  }, []);

  useEffect(() => {
    const content = contentRef.current;
    if (qrOpen && content) {
      content.scrollTo({
        top: content.scrollHeight,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  }, [qrOpen]);

  return (
    <StepContent viewRef={contentRef} trailingText={!!uri && !qrOpen}>
      {uri && link ? (
        <WalletStateBody
          icon={wallet.icon}
          state="plain"
          title={t(anyWalletKey('WalletModal-AppLink', anyWallet), params)}
          body={t('WalletModal-AppLink-Body')}
        >
          {opened && (
            <AlertInfo css={hintCss}>
              {t(anyWalletKey('WalletModal-AppLink-Hint', anyWallet), params)}
            </AlertInfo>
          )}
        </WalletStateBody>
      ) : (
        <WalletStateBody
          icon={wallet.icon}
          state="waiting"
          title={t(anyWalletKey('WalletModal-PreparingLink-Title', anyWallet), params)}
          body={t('WalletModal-PreparingLink')}
          status={true}
        />
      )}
      <Actions>
        {uri && link ? (
          <ActionAnchor href={link} variant="cta" fullWidth={true} onClick={handleOpen}>
            {openLabel}
          </ActionAnchor>
        ) : (
          <ActionButton type="button" variant="cta" fullWidth={true} disabled={true}>
            {openLabel}
          </ActionButton>
        )}
        <CopyUriButton uri={uri} variant="default" />
        {uri && <QrDisclosure uri={uri} wallet={wallet} open={qrOpen} onToggle={handleToggleQr} />}
      </Actions>
    </StepContent>
  );
});

type CopyUriButtonProps = {
  uri: string | undefined;
  variant: 'default' | 'filter';
};

const COPY_LABELS = {
  idle: 'WalletModal-Copy',
  pending: 'WalletModal-Copy',
  success: 'WalletModal-Copied',
  error: 'WalletModal-CopyFailed',
} as const;

const CopyUriButton = memo(function CopyUriButton({ uri, variant }: CopyUriButtonProps) {
  const { t } = useTranslation();
  const { copy, status } = useCopyToClipboard();

  const handleCopy = useCallback(() => {
    if (uri) {
      copy(uri);
    }
  }, [copy, uri]);

  return (
    <ActionButton
      type="button"
      variant={variant}
      borderless={variant !== 'filter'}
      aria-live="polite"
      fullWidth={true}
      disabled={!uri}
      onClick={handleCopy}
    >
      {t(COPY_LABELS[status])}
    </ActionButton>
  );
});

type QrDisclosureProps = {
  uri: string;
  wallet: WalletRef;
  open: boolean;
  onToggle: () => void;
};

const QrDisclosure = memo(function QrDisclosure({
  uri,
  wallet,
  open,
  onToggle,
}: QrDisclosureProps) {
  const { t } = useTranslation();
  const regionId = useId();
  const Icon = open ? ExpandLess : ExpandMore;

  return (
    <DisclosureGroup>
      <TextButton aria-expanded={open} aria-controls={regionId} onClick={onToggle}>
        {t('WalletModal-ShowQr')}
        <Icon aria-hidden={true} />
      </TextButton>
      <div id={regionId} hidden={!open}>
        {open && (
          <WalletQrCode
            uri={uri}
            label={t('WalletModal-QrLabel', { wallet: wallet.name })}
            icon={wallet.icon}
          />
        )}
      </div>
    </DisclosureGroup>
  );
});

const DisclosureGroup = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '12px',
    width: '100%',
  },
});
