// @vitest-environment happy-dom
import type { QRCodeToStringOptions } from 'qrcode';
import { toString as qrToString } from 'qrcode';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { WalletErrorKind } from '../../features/data/apis/wallet/connection-types.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { WalletState } from '../../features/data/reducers/wallet/wallet-types.ts';
import { WalletDialog } from './WalletDialog.tsx';
import {
  ALICE,
  activeOn,
  BASE_ACCOUNT,
  BSC,
  buttonNamed,
  click,
  createWalletTestStore,
  ETHEREUM,
  linkNamed,
  METAMASK,
  mount,
  RAINBOW,
  renderStatic,
  svgOf,
  type TestChain,
  text,
  WALLETCONNECT,
  walletRef,
} from './wallet-modal.test-helper.tsx';

vi.mock('qrcode', async importOriginal => {
  const actual = await importOriginal<{ toString: typeof qrToString }>();
  return { ...actual, toString: vi.fn(actual.toString) };
});

const renderQr = vi.mocked(qrToString) as unknown as Mock<
  (text: string, options: QRCodeToStringOptions) => Promise<string>
>;

const RAINBOW_REF = walletRef(RAINBOW);
const METAMASK_REF = walletRef(METAMASK);
const RAINBOW_APP: WalletOption = { ...RAINBOW, connect: 'app-link' };
const WALLETCONNECT_APP: WalletOption = { ...WALLETCONNECT, connect: 'app-link' };
const TRUST: WalletOption = {
  ...RAINBOW,
  id: 'wc:trust',
  name: 'Trust Wallet',
  icon: '/wallets/trust.svg',
  group: 'more',
};
const SAFE: WalletOption = {
  ...RAINBOW,
  id: 'wc:safe',
  name: 'Safe',
  icon: '/wallets/safe.svg',
  install: [],
  group: 'more',
};
const URI =
  'wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn';
const APP_LINK = `rainbow://wc?uri=${encodeURIComponent(URI)}`;
const WEB_LINK = 'https://app.rainbow.me/';

let mounted: Awaited<ReturnType<typeof mount>> | undefined;

beforeEach(() => {
  renderQr.mockReset();
});

afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

function options(
  list: WalletOption[],
  platform: WalletState['options']['platform'] = 'desktop'
): WalletState['options'] {
  return { status: 'ready', list, platform };
}

function render(wallet: Partial<WalletState>, chains?: TestChain[]) {
  return renderStatic(<WalletDialog />, createWalletTestStore(wallet, { chains }).store);
}

async function renderLive(wallet: Partial<WalletState>) {
  mounted = await mount(<WalletDialog />, createWalletTestStore(wallet).store);
  return mounted.container;
}

function dialog(host: HTMLElement) {
  const element = host.querySelector('[role="dialog"], [role="alertdialog"]');
  if (!element) {
    throw new Error('no dialog');
  }
  return element;
}

function byId(host: HTMLElement, id: string | null | undefined) {
  return id ? host.querySelector(`[id="${id}"]`) : null;
}

function title(host: HTMLElement) {
  return byId(host, dialog(host).getAttribute('aria-labelledby'));
}

function header(host: HTMLElement) {
  return host.querySelector('header');
}

function rows(root: ParentNode) {
  return Array.from(root.querySelectorAll('li'));
}

function rowButton(row: Element | undefined) {
  return row?.querySelector('button') ?? undefined;
}

function rowNamed(host: HTMLElement, name: string) {
  return rows(host).find(row => text(rowButton(row)).startsWith(name));
}

function sections(host: HTMLElement) {
  return Array.from(host.querySelectorAll('ul')).map(list => ({
    label: text(byId(host, list.getAttribute('aria-labelledby'))) || undefined,
    rows: rows(list).map(row => text(rowButton(row))),
  }));
}

function statuses(host: HTMLElement) {
  return Array.from(host.querySelectorAll('[role="status"]')).map(text);
}

function steps(host: HTMLElement) {
  return Array.from(host.querySelectorAll('ol li')).map(step => text(step.lastElementChild));
}

function details(host: HTMLElement) {
  const disclosure = host.querySelector('details');
  return (
    disclosure && {
      summary: text(disclosure.querySelector('summary')),
      open: disclosure.hasAttribute('open'),
      body: text(disclosure)
        .replace(text(disclosure.querySelector('summary')), '')
        .trim(),
    }
  );
}

function mockClipboard() {
  return vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
}

async function expectQrOf(host: HTMLElement, label: string, uri: string) {
  const image = host.querySelector(`img[alt="${label}"]`);
  expect(image).not.toBeNull();
  const call = renderQr.mock.calls.findIndex(([content]) => content === uri);
  expect(call).toBeGreaterThanOrEqual(0);
  expect(svgOf(image)).toBe(await renderQr.mock.results[call].value);
}

describe('WalletDialog', () => {
  describe('shell', () => {
    it('is a modal dialog labelled by "Connect a wallet" on the list', () => {
      const host = render({ modal: { step: 'list' } });

      expect(dialog(host).getAttribute('role')).toBe('dialog');
      expect(dialog(host).getAttribute('aria-modal')).toBe('true');
      expect(text(title(host))).toBe('Connect a wallet');
    });

    it('offers Close but no Back on the list', () => {
      const host = render({ modal: { step: 'list' } });

      expect(buttonNamed(host, 'Close')).toBeDefined();
      expect(buttonNamed(host, 'Back to wallet list')).toBeUndefined();
    });

    it('names the wallet in the step header with Back and Close', () => {
      const host = render({
        modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF },
      });

      expect(text(header(host))).toBe('Rainbow');
      expect(buttonNamed(header(host)!, 'Back to wallet list')).toBeDefined();
      expect(buttonNamed(header(host)!, 'Close')).toBeDefined();
    });

    it('labels the dialog with the step title', () => {
      const host = render({
        modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF },
      });

      expect(text(title(host))).toBe('Loading Rainbow…');
    });

    it('adds WalletConnect to the wallet name on the desktop QR step', () => {
      const host = render({
        modal: { step: 'qr', requestId: 'r1', wallet: RAINBOW_REF, uri: URI },
      });

      expect(text(header(host))).toBe('Rainbow · WalletConnect');
    });

    it('names only WalletConnect on the QR step of the any-wallet entry', () => {
      const host = render({
        modal: { step: 'qr', requestId: 'r1', wallet: walletRef(WALLETCONNECT), uri: URI },
      });

      expect(text(header(host))).toBe('WalletConnect');
    });

    it.each([
      { step: 'loading', modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF } },
      { step: 'qr', modal: { step: 'qr', requestId: 'r1', wallet: RAINBOW_REF, uri: URI } },
      {
        step: 'error',
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'unknown' },
      },
    ] as const)('scrolls the $step step in the styled scroll area', ({ modal }) => {
      const host = render({ modal });

      expect(title(host)?.closest('.scrollbar')).toBeTruthy();
    });

    it('is an alert dialog described by its body on a connect error', () => {
      const host = render({
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'no-accounts' },
      });

      expect(dialog(host).getAttribute('role')).toBe('alertdialog');
      expect(text(title(host))).toBe("Rainbow didn't share an account");
      expect(text(byId(host, dialog(host).getAttribute('aria-describedby')))).toBe(
        'Beefy needs at least one account to connect. Choose an account to share in Rainbow, then try again.'
      );
    });
  });

  describe('list', () => {
    it('shows loading wallets as busy, with no rows to pick', () => {
      const host = render({
        modal: { step: 'list' },
        options: { status: 'loading', list: [], platform: 'desktop' },
      });

      expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(statuses(host)).toEqual(['Loading wallets…']);
      expect(host.querySelectorAll('li button')).toHaveLength(0);
    });

    it('shows a load failure with Reload page', () => {
      const host = render({
        modal: { step: 'list' },
        options: { status: 'failed', list: [], platform: 'desktop' },
      });

      expect(text(host)).toContain("Couldn't load wallets");
      expect(text(host)).toContain(
        "Wallet support didn't download. Check your connection, then reload the page."
      );
      expect(buttonNamed(host, 'Reload page')).toBeDefined();
    });

    it('labels the detected and other sections when both have rows', () => {
      const host = render({ modal: { step: 'list' } });

      expect(sections(host)).toEqual([
        { label: 'Detected in this browser', rows: ['MetaMask In this browser Detected'] },
        {
          label: 'Other ways to connect',
          rows: [
            'Rainbow Scan a QR code with the app',
            'WalletConnect Scan a QR code with a phone wallet',
          ],
        },
      ]);
    });

    it('lists one unlabelled section when only one has rows', () => {
      const host = render({ modal: { step: 'list' }, options: options([RAINBOW, WALLETCONNECT]) });

      expect(sections(host).map(({ label }) => label)).toEqual([undefined]);
    });

    it('puts the last-used wallet in its own section first, marked Last used', () => {
      const host = render({
        modal: { step: 'list' },
        autoConnect: { mode: 'wallet', walletId: RAINBOW.id },
      });

      expect(sections(host)).toEqual([
        { label: 'Last used', rows: ['Rainbow Scan a QR code with the app Last used'] },
        { label: 'Detected in this browser', rows: ['MetaMask In this browser Detected'] },
        {
          label: 'Other ways to connect',
          rows: ['WalletConnect Scan a QR code with a phone wallet'],
        },
      ]);
    });

    it.each([
      { option: METAMASK, subtitle: 'In this browser' },
      { option: RAINBOW, subtitle: 'Scan a QR code with the app' },
      { option: WALLETCONNECT, subtitle: 'Scan a QR code with a phone wallet' },
      { option: RAINBOW_APP, subtitle: 'Opens the app' },
      { option: WALLETCONNECT_APP, subtitle: 'Any wallet app, here or on another device' },
      { option: BASE_ACCOUNT, subtitle: 'Opens in a popup window' },
    ])('gives a $option.connect row of $option.name its subtitle', ({ option, subtitle }) => {
      const host = render({ modal: { step: 'list' }, options: options([option]) });

      expect(text(rowButton(rowNamed(host, option.name)))).toContain(subtitle);
    });

    it('says a popup wallet opens in a new window on mobile', () => {
      const host = render({
        modal: { step: 'list' },
        options: options([BASE_ACCOUNT], 'mobile'),
      });

      expect(text(rowButton(rowNamed(host, 'Base Account')))).toBe(
        'Base Account Opens in a new window'
      );
    });

    it('renders each wallet icon with an empty alt', () => {
      const host = render({ modal: { step: 'list' } });

      for (const option of [METAMASK, RAINBOW, WALLETCONNECT]) {
        const icon = rowButton(rowNamed(host, option.name))?.querySelector('img');
        expect(icon?.getAttribute('src')).toBe(option.icon);
        expect(icon?.getAttribute('alt')).toBe('');
      }
    });

    it('offers an Install link beside a row that is not installed', () => {
      const host = render({ modal: { step: 'list' } });
      const row = rowNamed(host, 'Rainbow');

      const install = linkNamed(row!, 'Install');
      expect(install?.getAttribute('href')).toBe(RAINBOW.install[0].url);
      expect(install?.getAttribute('target')).toBe('_blank');
      expect(install?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(rowButton(row)?.contains(install!)).toBe(false);
    });

    it('offers no Install link for an installed wallet, one without links, or the last used', () => {
      const installedWithLinks = { ...METAMASK, install: RAINBOW.install };
      const host = render({
        modal: { step: 'list' },
        options: options([installedWithLinks, RAINBOW, WALLETCONNECT]),
        autoConnect: { mode: 'wallet', walletId: RAINBOW.id },
      });

      expect(host.querySelectorAll('a')).toHaveLength(0);
    });

    it('scrolls the rows in the styled scroll area', () => {
      const host = render({ modal: { step: 'list' } });

      expect(rows(host)[0]?.closest('.scrollbar')).toBeTruthy();
    });

    it('shows the declined banner and marks the wallet Declined', () => {
      const host = render({ modal: { step: 'list', rejected: RAINBOW_REF } });

      expect(statuses(host)).toEqual([
        'Request declined in Rainbow Pick it again to retry, or choose another wallet.',
      ]);
      expect(text(rowButton(rowNamed(host, 'Rainbow')))).toBe(
        'Rainbow Scan a QR code with the app Declined'
      );
    });

    it('shows no declined banner without a rejection', () => {
      const host = render({ modal: { step: 'list' } });

      expect(statuses(host)).toEqual([]);
      expect(text(host)).not.toContain('Declined');
    });

    describe('more wallets', () => {
      const GROUPED = options([METAMASK, TRUST, WALLETCONNECT, SAFE]);

      it('keeps grouped wallets behind a collapsed More wallets button', () => {
        const host = render({ modal: { step: 'list' }, options: GROUPED });

        expect(buttonNamed(host, 'More wallets')?.getAttribute('aria-expanded')).toBe('false');
        expect(rowNamed(host, 'Trust Wallet')).toBeUndefined();
      });

      it('has no More wallets button when nothing is grouped', () => {
        const host = render({ modal: { step: 'list' } });

        expect(buttonNamed(host, 'More wallets')).toBeUndefined();
      });

      it('adds the grouped wallets to the end of the same list and removes the button', async () => {
        const host = await renderLive({ modal: { step: 'list' }, options: GROUPED });

        await click(buttonNamed(host, 'More wallets'));

        expect(buttonNamed(host, 'More wallets')).toBeUndefined();
        expect(sections(host)).toEqual([
          { label: 'Detected in this browser', rows: ['MetaMask In this browser Detected'] },
          {
            label: 'Other ways to connect',
            rows: [
              'WalletConnect Scan a QR code with a phone wallet',
              'Trust Wallet Scan a QR code with the app',
              'Safe Scan a QR code with the app',
            ],
          },
        ]);
      });

      it('moves focus to the first added wallet', async () => {
        const host = await renderLive({ modal: { step: 'list' }, options: GROUPED });

        await click(buttonNamed(host, 'More wallets'));

        expect(document.activeElement).toBe(rowButton(rowNamed(host, 'Trust Wallet')));
      });
    });

    describe('forget address', () => {
      it('offers to forget a known address while nothing is active', () => {
        const host = render({ modal: { step: 'list' }, address: ALICE, active: null });

        expect(text(host)).toContain('Previously connected as 0xAa...000A');
        expect(buttonNamed(host, 'Forget address')).toBeDefined();
      });

      it('does not offer to forget an active address', () => {
        const host = render({
          modal: { step: 'list' },
          address: ALICE,
          active: activeOn(METAMASK.id),
        });

        expect(buttonNamed(host, 'Forget address')).toBeUndefined();
      });

      it('does not offer to forget without an address', () => {
        const host = render({ modal: { step: 'list' }, address: undefined, active: null });

        expect(buttonNamed(host, 'Forget address')).toBeUndefined();
        expect(text(host)).not.toContain('Previously connected');
      });
    });
  });

  describe('waiting steps', () => {
    function connecting(option: WalletOption, platform: 'desktop' | 'mobile' = 'desktop') {
      return render({
        options: options([option], platform),
        modal: { step: 'connecting', requestId: 'r1', wallet: walletRef(option) },
      });
    }

    it('loading shows its title, a status and Use a different wallet', () => {
      const host = render({ modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF } });

      expect(text(title(host))).toBe('Loading Rainbow…');
      expect(statuses(host)).toEqual(['Getting the wallet ready.']);
      expect(buttonNamed(host, 'Use a different wallet')).toBeDefined();
      expect(buttonNamed(host, 'Try again')).toBeUndefined();
    });

    it('shows the wallet icon with an empty alt', () => {
      const host = render({ modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF } });

      expect(
        Array.from(host.querySelectorAll('img')).map(icon => [
          icon.getAttribute('src'),
          icon.getAttribute('alt'),
        ])
      ).toContainEqual([RAINBOW.icon, '']);
    });

    it('asks to approve in a browser wallet, with the toolbar hint on desktop', () => {
      const host = connecting(METAMASK);

      expect(text(title(host))).toBe('Approve the connection in MetaMask');
      expect(statuses(host)).toEqual([
        'MetaMask has a connection request waiting. Confirm it there to finish.',
      ]);
      expect(text(host)).toContain(
        "Don't see it? Click the MetaMask icon in your browser's toolbar to open the request."
      );
      expect(buttonNamed(host, 'Use a different wallet')).toBeDefined();
    });

    it('asks to approve in a browser wallet on mobile without the toolbar hint', () => {
      const host = connecting(METAMASK, 'mobile');

      expect(statuses(host)).toEqual([
        'MetaMask will show a connection request on this screen. Approve it to finish.',
      ]);
      expect(text(host)).not.toContain("Don't see it?");
    });

    it.each([
      {
        platform: 'desktop',
        body: 'A window opened at keys.coinbase.com. Approve the connection there.',
      },
      {
        platform: 'mobile',
        body: 'Coinbase opened in a new window. Approve the connection there, then come back.',
      },
    ] as const)('sends a popup wallet to its window on $platform', ({ platform, body }) => {
      const host = connecting(BASE_ACCOUNT, platform);

      expect(text(title(host))).toBe('Continue in the Coinbase window');
      expect(statuses(host)).toEqual([body]);
      expect(text(host)).toContain('No window? Your browser may have blocked it.');
      expect(buttonNamed(host, 'Use a different wallet')).toBeDefined();
      expect(buttonNamed(host, 'Try again')).toBeUndefined();
    });
  });

  describe('QR steps', () => {
    const QR: WalletState['modal'] = { step: 'qr', requestId: 'r1', wallet: RAINBOW_REF, uri: URI };

    it('prepares the code with a placeholder, the steps and a disabled copy button', () => {
      const host = render({
        modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF },
      });

      expect(text(title(host))).toBe('Scan with Rainbow');
      const placeholder = host.querySelector('[role="img"][aria-label="QR code loading"]');
      expect(text(placeholder)).toBe('Preparing code…');
      expect(steps(host)).toEqual([
        'Open Rainbow on your phone',
        'Open its QR scanner and scan this code',
        'Approve the connection in the app',
      ]);
      expect(buttonNamed(host, 'Copy connection link')?.disabled).toBe(true);
    });

    it('shows the QR of the raw URI labelled for the wallet', async () => {
      const host = await renderLive({ modal: QR });

      await expectQrOf(host, 'QR code for connecting Rainbow', URI);
      expect(host.querySelector('[aria-label="QR code loading"]')).toBeNull();
    });

    it('shows the wallet icon in the middle of the code', async () => {
      const host = await renderLive({ modal: QR });

      const frame = host.querySelector('img[alt="QR code for connecting Rainbow"]')?.parentElement;
      const icon = Array.from(frame?.querySelectorAll('img') ?? []).find(
        image => image.getAttribute('src') === RAINBOW.icon
      );
      expect(icon?.getAttribute('alt')).toBe('');
    });

    it('copies the raw URI and confirms it', async () => {
      const writeText = mockClipboard();
      const host = await renderLive({ modal: QR });

      await click(buttonNamed(host, 'Copy connection link'));

      expect(writeText.mock.calls).toEqual([[URI]]);
      expect(buttonNamed(host, 'Link copied')).toBeDefined();
      expect(buttonNamed(host, 'Copy connection link')).toBeUndefined();
    });

    it('says so when the copy fails', async () => {
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
      const host = await renderLive({ modal: QR });

      await click(buttonNamed(host, 'Copy connection link'));

      expect(buttonNamed(host, "Couldn't copy. Try again.")).toBeDefined();
      expect(buttonNamed(host, 'Link copied')).toBeUndefined();
    });

    it('prepares two steps and a disabled web app button for a wallet with a web app', () => {
      const host = render({
        options: options([{ ...RAINBOW, webApp: true }]),
        modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF },
      });

      expect(steps(host)).toEqual([
        'Open Rainbow on your phone',
        'Scan this code with its WalletConnect scanner',
      ]);
      expect(buttonNamed(host, 'Open the Rainbow web app')?.disabled).toBe(true);
    });

    it('offers the web app with two steps when there is a web link', () => {
      const host = render({ modal: { ...QR, webLink: WEB_LINK } });

      expect(steps(host)).toEqual([
        'Open Rainbow on your phone',
        'Scan this code with its WalletConnect scanner',
      ]);
      const link = linkNamed(host, 'Open the Rainbow web app');
      expect(link?.getAttribute('href')).toBe(WEB_LINK);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('has no web app link without a web link', () => {
      const host = render({ modal: QR });

      expect(text(host)).not.toContain('web app');
    });

    it('shows the install link in the footer', () => {
      const host = render({ modal: QR });

      expect(text(host)).toContain("Don't have Rainbow?");
      const link = linkNamed(host, 'Get it on the Chrome Web Store');
      expect(link?.getAttribute('href')).toBe(RAINBOW.install[0].url);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('speaks of any wallet app for the any-wallet entry', () => {
      const host = render({
        modal: { step: 'qr', requestId: 'r1', wallet: walletRef(WALLETCONNECT), uri: URI },
      });

      expect(text(title(host))).toBe('Scan with your wallet app');
      expect(text(host)).toContain('Any wallet that supports WalletConnect can scan this code.');
      expect(steps(host)[0]).toBe('Open your wallet app on your phone');
      expect(text(host)).not.toContain("Don't have");
    });
  });

  describe('app-link steps', () => {
    const APP: WalletState['modal'] = {
      step: 'app-link',
      requestId: 'r1',
      wallet: RAINBOW_REF,
      uri: URI,
      link: APP_LINK,
    };
    const PHONE = options([RAINBOW_APP, WALLETCONNECT_APP], 'mobile');

    it('prepares the link with both buttons disabled', () => {
      const host = render({
        options: PHONE,
        modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF },
      });

      expect(text(title(host))).toBe('Getting Rainbow ready');
      expect(statuses(host)).toEqual(['Preparing a link that opens the app.']);
      expect(buttonNamed(host, 'Open Rainbow')?.disabled).toBe(true);
      expect(buttonNamed(host, 'Copy connection link')?.disabled).toBe(true);
      expect(linkNamed(host, 'Get it on the Chrome Web Store')).toBeDefined();
    });

    it('opens the wallet through a link to the app link', () => {
      const host = render({ options: PHONE, modal: APP });

      expect(text(title(host))).toBe('Approve in Rainbow');
      expect(text(host)).toContain(
        'Open the app, approve the connection, then come back to this page.'
      );
      const link = linkNamed(host, 'Open Rainbow');
      expect(link?.getAttribute('href')).toBe(APP_LINK);
      expect(link?.hasAttribute('target')).toBe(false);
    });

    it('copies the raw URI, not the app link', async () => {
      const writeText = mockClipboard();
      const host = await renderLive({ options: PHONE, modal: APP });

      await click(buttonNamed(host, 'Copy connection link'));

      expect(writeText.mock.calls).toEqual([[URI]]);
      expect(buttonNamed(host, 'Link copied')).toBeDefined();
    });

    it('shows the QR for another device only once asked', async () => {
      const host = await renderLive({ options: PHONE, modal: APP });
      const toggle = buttonNamed(host, 'Wallet on another device? Show QR code');

      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
      expect(host.querySelector('img[alt="QR code for connecting Rainbow"]')).toBeNull();

      await click(toggle);

      expect(toggle?.getAttribute('aria-expanded')).toBe('true');
      await expectQrOf(host, 'QR code for connecting Rainbow', URI);
      expect(renderQr.mock.calls.map(([content]) => content)).not.toContain(APP_LINK);
    });

    it('scrolls the step to its end, padding included, when the QR is shown', async () => {
      const scrolled: Array<{ element: Element; options: unknown }> = [];
      vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation(function (
        this: HTMLElement,
        options?: ScrollToOptions | number
      ) {
        scrolled.push({ element: this, options });
      });
      const host = await renderLive({ options: PHONE, modal: APP });

      await click(buttonNamed(host, 'Wallet on another device? Show QR code'));

      expect(scrolled).toHaveLength(1);
      const [{ element, options: scrollOptions }] = scrolled;
      expect(element.classList.contains('scrollbar')).toBe(true);
      expect(element.contains(title(host))).toBe(true);
      expect(element.querySelector('img[alt="QR code for connecting Rainbow"]')).not.toBeNull();
      expect(scrollOptions).toMatchObject({ top: element.scrollHeight });
    });

    it('speaks of your wallet app for the any-wallet entry', () => {
      const host = render({
        options: PHONE,
        modal: { ...APP, wallet: walletRef(WALLETCONNECT_APP), link: URI },
      });

      expect(text(title(host))).toBe('Approve in your wallet app');
      expect(linkNamed(host, 'Open your wallet app')?.getAttribute('href')).toBe(URI);
    });

    it('navigates nowhere until the link is tapped', async () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => undefined);
      const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => undefined);
      const programmaticClick = vi.spyOn(HTMLElement.prototype, 'click');
      const clicked: EventTarget[] = [];
      const recordClick = (event: Event) => {
        if (event.target) {
          clicked.push(event.target);
        }
      };
      window.addEventListener('click', recordClick, true);
      const href = window.location.href;

      try {
        const host = await renderLive({ options: PHONE, modal: APP });

        expect(linkNamed(host, 'Open Rainbow')).toBeDefined();
      } finally {
        window.removeEventListener('click', recordClick, true);
      }
      expect(open).not.toHaveBeenCalled();
      expect(assign).not.toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
      expect(programmaticClick).not.toHaveBeenCalled();
      expect(clicked).toEqual([]);
      expect(window.location.href).toBe(href);
    });
  });

  describe('error steps', () => {
    function error(kind: WalletErrorKind, option: WalletOption = RAINBOW, detail?: string) {
      return render({
        options: options([option], option.connect === 'app-link' ? 'mobile' : 'desktop'),
        modal: {
          step: 'error',
          requestId: 'r1',
          wallet: walletRef(option),
          error: kind,
          ...(detail && { detail }),
        },
      });
    }

    it.each([
      {
        kind: 'pending-request',
        title: 'Rainbow already has a request open',
        body: 'Open Rainbow and approve or reject the waiting request, then try again.',
        actions: ['Try again', 'Use a different wallet'],
      },
      {
        kind: 'expired',
        title: 'The QR code expired',
        body: 'Codes only stay valid for a short time. Get a new one and scan it with Rainbow.',
        actions: ['Get a new code', 'Use a different wallet'],
      },
      {
        kind: 'no-accounts',
        title: "Rainbow didn't share an account",
        body: 'Beefy needs at least one account to connect. Choose an account to share in Rainbow, then try again.',
        actions: ['Try again', 'Use a different wallet'],
      },
      {
        kind: 'load-failed',
        title: "Couldn't load Rainbow",
        body: "The wallet's code didn't download. Check your connection and try again, or reload the page.",
        actions: ['Try again', 'Reload page', 'Use a different wallet'],
      },
      {
        kind: 'unknown',
        title: 'Connection failed',
        body: 'Rainbow reported an error. Try again, or choose another wallet.',
        actions: ['Try again', 'Use a different wallet'],
      },
      {
        kind: 'unsupported',
        title: 'Connection failed',
        body: 'Rainbow reported an error. Try again, or choose another wallet.',
        actions: ['Try again', 'Use a different wallet'],
      },
    ] as const)(
      '$kind shows its title, body and actions',
      ({ kind, title: heading, body, actions }) => {
        const host = error(kind);

        expect(text(title(host))).toBe(heading);
        expect(text(byId(host, dialog(host).getAttribute('aria-describedby')))).toBe(body);
        const body_ = host.querySelector('header')?.nextElementSibling;
        expect(
          Array.from(body_?.querySelectorAll('button') ?? []).map(button => text(button))
        ).toEqual(actions);
      }
    );

    it('says the link expired for an app-link wallet', () => {
      const host = error('expired', RAINBOW_APP);

      expect(text(title(host))).toBe('The connection link expired');
      expect(buttonNamed(host, 'Get a new link')).toBeDefined();
    });

    it('speaks of your wallet app for the any-wallet entry', () => {
      const host = error('unknown', WALLETCONNECT);

      expect(text(host)).toContain(
        'Your wallet app reported an error. Try again, or choose another wallet.'
      );
    });

    it('shows the message from the wallet, open, when there is one', () => {
      expect(details(error('unknown', RAINBOW, 'Internal JSON-RPC error.'))).toEqual({
        summary: 'Message from the wallet',
        open: true,
        body: 'Internal JSON-RPC error.',
      });
    });

    it('has no message disclosure without a detail', () => {
      expect(details(error('unknown'))).toBeNull();
    });
  });

  describe('network steps', () => {
    const CHAINS = [ETHEREUM, BSC];

    function network(
      error: WalletErrorKind,
      {
        detail,
        active = activeOn(METAMASK.id),
      }: { detail?: string; active?: WalletState['active'] } = {}
    ) {
      return render(
        {
          active,
          modal: {
            step: 'switch-chain-error',
            wallet: METAMASK_REF,
            chainId: BSC.id,
            error,
            ...(detail && { detail }),
          },
        },
        CHAINS
      );
    }

    it('asks to switch in the wallet when it cannot switch for Beefy', () => {
      const host = network('unsupported', { detail: 'Not supported' });

      expect(dialog(host).getAttribute('role')).toBe('dialog');
      expect(text(title(host))).toBe('Switch the network in MetaMask');
      expect(text(host)).toContain(
        "MetaMask can't change networks on Beefy's behalf. Open MetaMask and pick the network below yourself."
      );
      expect(text(host)).toContain('MetaMask is on Ethereum');
      expect(text(host)).toContain('Switch to BNB Chain');
      expect(details(host)).toEqual({
        summary: 'Message from the wallet',
        open: false,
        body: 'Not supported',
      });
    });

    it('names an unknown current network as unsupported', () => {
      const host = network('unsupported', {
        active: { walletId: METAMASK.id, address: ALICE, networkChainId: 999, chainId: null },
      });

      expect(text(host)).toContain('MetaMask is on Unsupported Chain');
    });

    it('reports any other failure as an alert with the message open', () => {
      const host = network('unknown', { detail: 'Unrecognized chain ID' });

      expect(dialog(host).getAttribute('role')).toBe('alertdialog');
      expect(text(title(host))).toBe("Couldn't switch the network");
      expect(text(byId(host, dialog(host).getAttribute('aria-describedby')))).toBe(
        "MetaMask didn't switch to BNB Chain. Switch it in MetaMask yourself, then come back."
      );
      expect(details(host)?.open).toBe(true);
    });

    it.each(['unsupported', 'unknown'] as const)('%s offers Done and Close but no Back', kind => {
      const host = network(kind);

      expect(buttonNamed(host, 'Done')).toBeDefined();
      expect(buttonNamed(host, 'Close')).toBeDefined();
      expect(buttonNamed(host, 'Back to wallet list')).toBeUndefined();
      expect(buttonNamed(host, 'Try again')).toBeUndefined();
      expect(buttonNamed(host, 'Use a different wallet')).toBeUndefined();
    });
  });
});
