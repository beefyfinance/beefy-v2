import { type QRCodeToStringOptions, toString as renderQrSvg } from 'qrcode';
import { memo, useEffect, useState } from 'react';
import { styled } from '#styles/jsx';

const QR_SIZE = 200;

const QR_OPTIONS = {
  type: 'svg',
  margin: 4,
  color: { dark: '#000000ff', light: '#ffffffff' },
} as const satisfies QRCodeToStringOptions;

type QrImage = { uri: string; src: string | undefined };

export type WalletQrCodeProps = {
  uri: string;
  label: string;
};

export const WalletQrCode = memo(function WalletQrCode({ uri, label }: WalletQrCodeProps) {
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
  if (!uri || (generated && !generated.src)) {
    return null;
  }

  return (
    <QrFrame>
      {generated?.src && <img src={generated.src} alt={label} width={QR_SIZE} height={QR_SIZE} />}
    </QrFrame>
  );
});

export const WalletQrPlaceholder = memo(function WalletQrPlaceholder() {
  return <QrFrame />;
});

const QrFrame = styled('div', {
  base: {
    flexShrink: 0,
    width: '200px',
    height: '200px',
    overflow: 'hidden',
    borderRadius: '8px',
    backgroundColor: 'white',
    '& img': {
      display: 'block',
      width: '100%',
      height: '100%',
    },
  },
});
