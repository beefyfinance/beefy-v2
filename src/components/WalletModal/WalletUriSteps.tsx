import { memo, type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import { prefersReducedMotion } from '../../helpers/motion.ts';
import { useCopyToClipboard } from '../../hooks/useCopyToClipboard.ts';
import CheckIcon from '../../images/icons/checkmark.svg?react';
import ExternalLinkIcon from '../../images/icons/external-link.svg?react';
import ExpandLess from '../../images/icons/mui/ExpandLess.svg?react';
import ExpandMore from '../../images/icons/mui/ExpandMore.svg?react';
import CopyIcon from '../../images/icons/mui/FileCopy.svg?react';
import { WalletInstallFooter } from './WalletInstallFooter.tsx';
import { WalletQrCode, WalletQrPlaceholder } from './WalletQrCode.tsx';
import { WalletStateBody } from './WalletStateBody.tsx';
import { StepText, StepTitle, TextButton } from './WalletStepLayout.tsx';
import { ActionAnchor, ActionButton, Actions, StepContent } from './wallet-step-styles.ts';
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
    <>
      <StepContent>
        <Heading>
          <StepTitle>{t(anyWalletKey('WalletModal-Scan', anyWallet), params)}</StepTitle>
          {anyWallet && <StepText>{t('WalletModal-Scan-Body-any')}</StepText>}
        </Heading>
        {uri ? (
          <WalletQrCode uri={uri} label={t('WalletModal-QrLabel', params)} icon={wallet.icon} />
        ) : (
          <WalletQrPlaceholder />
        )}
        <Steps>
          <Step number={1}>{t(anyWalletKey('WalletModal-Step-Open', anyWallet), params)}</Step>
          <Step number={2}>
            {t(webApp ? 'WalletModal-Step-ScanWalletConnect' : 'WalletModal-Step-Scan')}
          </Step>
          {!webApp && <Step number={3}>{t('WalletModal-Step-Approve')}</Step>}
        </Steps>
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
      <WalletInstallFooter option={option} />
    </>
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
    <>
      <StepContent ref={contentRef} trailingText={!!uri && !qrOpen}>
        {uri && link ? (
          <WalletStateBody
            icon={wallet.icon}
            state="plain"
            title={t(anyWalletKey('WalletModal-AppLink', anyWallet), params)}
            body={t('WalletModal-AppLink-Body')}
          />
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
            <ActionAnchor href={link} variant="cta" fullWidth={true}>
              {openLabel}
              <ExternalLinkIcon aria-hidden={true} />
            </ActionAnchor>
          ) : (
            <ActionButton type="button" variant="cta" fullWidth={true} disabled={true}>
              {openLabel}
            </ActionButton>
          )}
          <CopyUriButton uri={uri} variant="default" />
          {uri && (
            <QrDisclosure uri={uri} wallet={wallet} open={qrOpen} onToggle={handleToggleQr} />
          )}
        </Actions>
      </StepContent>
      <WalletInstallFooter option={option} />
    </>
  );
});

type StepProps = {
  number: number;
  children: ReactNode;
};

const Step = memo(function Step({ number, children }: StepProps) {
  return (
    <StepItem>
      <StepNumber aria-hidden="true">{number}</StepNumber>
      <span>{children}</span>
    </StepItem>
  );
});

type CopyUriButtonProps = {
  uri: string | undefined;
  variant: 'default' | 'filter';
};

const CopyUriButton = memo(function CopyUriButton({ uri, variant }: CopyUriButtonProps) {
  const { t } = useTranslation();
  const { copy, status } = useCopyToClipboard();

  const handleCopy = useCallback(() => {
    if (uri) {
      copy(uri);
    }
  }, [copy, uri]);

  if (status === 'success') {
    return (
      <CopiedButton type="button" fullWidth={true} onClick={handleCopy}>
        <CheckIcon aria-hidden={true} />
        {t('WalletModal-Copied')}
      </CopiedButton>
    );
  }

  return (
    <ActionButton
      type="button"
      variant={variant}
      fullWidth={true}
      disabled={!uri}
      onClick={handleCopy}
    >
      <CopyIcon aria-hidden={true} />
      {t('WalletModal-Copy')}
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

const Heading = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '8px',
  },
});

const Steps = styled('ol', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    width: '100%',
    margin: 0,
    padding: 0,
    listStyle: 'none',
    textAlign: 'left',
  },
});

const StepItem = styled('li', {
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    textStyle: 'body.md',
    color: 'text.middle',
  },
});

const StepNumber = styled('span', {
  base: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    width: '24px',
    height: '24px',
    borderRadius: '50%',
    textStyle: 'body.sm.medium',
    color: 'text.middle',
    backgroundColor: 'background.content',
  },
});

const CopiedButton = styled(ActionButton, {
  base: {
    color: 'status.ready.text',
    backgroundColor: 'status.ready.background',
    borderColor: 'status.ready.background',
  },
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
