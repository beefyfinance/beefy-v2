// @vitest-environment happy-dom
import type { QRCodeToStringOptions } from 'qrcode';
import { toString as qrToString } from 'qrcode';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { WalletQrCode } from './WalletQrCode.tsx';
import { flush, svgOf } from './wallet-modal.test-helper.tsx';

vi.mock('qrcode', async importOriginal => {
  const actual = await importOriginal<{ toString: typeof qrToString }>();
  return { ...actual, toString: vi.fn(actual.toString) };
});

const renderQr = vi.mocked(qrToString) as unknown as Mock<
  (text: string, options: QRCodeToStringOptions) => Promise<string>
>;

const URI =
  'wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn';
const LABEL = 'QR code for connecting Rainbow';
const ICON = '/wallets/rainbow.svg';

let root: Root | undefined;
let container: HTMLDivElement | undefined;

beforeEach(() => {
  renderQr.mockReset();
});

afterEach(async () => {
  const mounted = root;
  root = undefined;
  if (mounted) {
    await act(async () => mounted.unmount());
  }
  container?.remove();
  container = undefined;
  vi.restoreAllMocks();
});

async function render(uri: string) {
  if (!container || !root) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  const mounted = root;
  await act(async () => {
    mounted.render(<WalletQrCode uri={uri} label={LABEL} icon={ICON} />);
  });
  await flush();
  return container;
}

describe('WalletQrCode', () => {
  it('shows the QR of the raw URI as an image labelled with its text', async () => {
    const host = await render(URI);

    expect(renderQr).toHaveBeenCalledTimes(1);
    expect(renderQr).toHaveBeenCalledWith(URI, expect.objectContaining({ type: 'svg' }));
    const image = host.querySelector(`img[alt="${LABEL}"]`);
    expect(svgOf(image)).toBe(await renderQr.mock.results[0].value);
  });

  it('shows the wallet icon in the middle of the drawn QR', async () => {
    const host = await render(URI);

    const icon = host.querySelector(`img[src="${ICON}"]`);
    expect(icon?.getAttribute('alt')).toBe('');
  });

  it('draws dark modules on a light background with a quiet zone', async () => {
    await render(URI);

    expect(renderQr).toHaveBeenCalledWith(
      URI,
      expect.objectContaining({
        margin: 4,
        color: { dark: '#000000ff', light: '#ffffffff' },
      })
    );
  });

  it('corrects enough errors to read past the icon', async () => {
    await render(URI);

    expect(renderQr).toHaveBeenCalledWith(
      URI,
      expect.objectContaining({ errorCorrectionLevel: 'Q' })
    );
  });

  it('renders nothing for an empty URI', async () => {
    const host = await render('');

    expect(host.innerHTML).toBe('');
    expect(renderQr).not.toHaveBeenCalled();
  });

  it('shows no image and no error while the QR is generated', async () => {
    renderQr.mockImplementationOnce(() => new Promise<string>(() => {}));

    const host = await render(URI);

    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toBe('');
  });

  it('says to copy the link instead and warns when generation fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = new Error('too long');
    renderQr.mockRejectedValueOnce(error);

    const host = await render(URI);

    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      "Couldn't create the QR code. Copy the connection link instead."
    );
    expect(warn.mock.calls).toEqual([['[wallet] qr-failed', { error }]]);
  });

  it('never shows the QR of a previous URI', async () => {
    let resolveFirst: (svg: string) => void = () => {};
    renderQr.mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          resolveFirst = resolve;
        })
    );
    const next = `${URI}&expiryTimestamp=2`;

    await render(URI);
    const host = await render(next);
    await act(async () => resolveFirst('<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>'));
    await flush();

    expect(renderQr.mock.calls.map(([text]) => text)).toEqual([URI, next]);
    const images = host.querySelectorAll(`img[alt="${LABEL}"]`);
    expect(images).toHaveLength(1);
    expect(svgOf(images[0])).toBe(await renderQr.mock.results[1].value);
  });
});
