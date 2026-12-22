import { type QRCodeToStringOptions, toString as renderQrSvg } from 'qrcode';
import { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { CircularProgress } from '../CircularProgress/CircularProgress.tsx';

const QR_SIZE = 248;
const ICON_SIZE = 44;

// smaller on short windows so the QR step fits; 188px still gives ~2.6px per module
const qrBox = {
  flexShrink: 0,
  width: '248px',
  height: '248px',
  '@media (max-height: 700px)': { width: '208px', height: '208px' },
  '@media (max-height: 620px)': { width: '188px', height: '188px' },
} as const;

const QR_OPTIONS = {
  type: 'svg',
  margin: 4,
  errorCorrectionLevel: 'Q',
  color: { dark: '#000000ff', light: '#ffffffff' },
} as const satisfies QRCodeToStringOptions;

type QrImage = { uri: string; src: string | undefined };

export type WalletQrCodeProps = {
  uri: string;
  label: string;
  icon: string;
};

export const WalletQrCode = memo(function WalletQrCode({ uri, label, icon }: WalletQrCodeProps) {
  const [image, setImage] = useState<QrImage | undefined>(undefined);

  useEffect(() => {
    if (!uri) {
      return;
    }
    let current = true;
    renderQrSvg(uri, QR_OPTIONS).then(
      svg => {
        if (current) {
          setImage({ uri, src: `data:image/svg+xml,${encodeURIComponent(svg)}` });
        }
      },
      (error: unknown) => {
        console.warn('[wallet] qr-failed', { error });
        if (current) {
          setImage({ uri, src: undefined });
        }
      }
    );
    return () => {
      current = false;
    };
  }, [uri]);

  const generated = image?.uri === uri ? image : undefined;
  if (!uri) {
    return null;
  }
  if (generated && !generated.src) {
    return <WalletQrFailed />;
  }

  return (
    <QrFrame>
      {generated?.src && (
        <>
          <QrImage src={generated.src} alt={label} width={QR_SIZE} height={QR_SIZE} />
          <QrIcon>
            <img src={icon} alt="" width={ICON_SIZE} height={ICON_SIZE} />
          </QrIcon>
        </>
      )}
    </QrFrame>
  );
});

const WalletQrFailed = memo(function WalletQrFailed() {
  const { t } = useTranslation();

  return <Placeholder role="status">{t('WalletModal-QrFailed')}</Placeholder>;
});

export const WalletQrPlaceholder = memo(function WalletQrPlaceholder() {
  const { t } = useTranslation();

  return (
    <Placeholder role="img" aria-label={t('WalletModal-QrLoading')}>
      <CircularProgress size={32} />
      <span>{t('WalletModal-PreparingQr')}</span>
    </Placeholder>
  );
});

const QrFrame = styled('div', {
  base: {
    display: 'grid',
    placeItems: 'center',
    ...qrBox,
    overflow: 'hidden',
    borderRadius: '12px',
    backgroundColor: 'white',
  },
});

const QrImage = styled('img', {
  base: {
    gridArea: '1 / 1',
    display: 'block',
    width: '100%',
    height: '100%',
  },
});

const QrIcon = styled('div', {
  base: {
    gridArea: '1 / 1',
    display: 'flex',
    width: '21%', // the icon keeps its share of the code as the code shrinks
    padding: '4px',
    borderRadius: '12px',
    backgroundColor: 'white',
    '& img': {
      width: '100%',
      height: 'auto',
      aspectRatio: '1 / 1',
      objectFit: 'contain',
      borderRadius: '10px',
    },
  },
});

const Placeholder = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '12px',
    ...qrBox,
    borderRadius: '12px',
    borderWidth: '2px',
    borderStyle: 'dashed',
    borderColor: 'background.border',
    padding: '24px',
    textStyle: 'body.md',
    textAlign: 'center',
    color: 'text.dark',
  },
});
