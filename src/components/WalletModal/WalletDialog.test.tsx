// @vitest-environment happy-dom
import type { QRCodeToStringOptions } from 'qrcode';
import { toString as qrToString } from 'qrcode';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { WalletErrorKind } from '../../features/data/apis/wallet/connection-types.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { WalletState } from '../../features/data/reducers/wallet/wallet-types.ts';
import { WalletDialog } from './WalletDialog.tsx';
import { WalletQrCode } from './WalletQrCode.tsx';
import {
  ALICE,
  activeOn,
  BASE_ACCOUNT,
  BROWSER_WALLET,
  buttonNamed,
  click,
  createWalletTestStore,
  linkNamed,
  METAMASK,
  mount,
  RAINBOW,
  renderStatic,
  svgOf,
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
const GROUPED_OPTIONS: WalletState['options'] = {
  status: 'ready',
  list: [METAMASK, { ...RAINBOW, group: 'more' }, WALLETCONNECT],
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

function render(wallet: Partial<WalletState>) {
  return renderStatic(<WalletDialog />, createWalletTestStore(wallet).store);
}

async function renderLive(wallet: Partial<WalletState>) {
  mounted = await mount(<WalletDialog />, createWalletTestStore(wallet).store);
  return mounted.container;
}

async function expectQrOf(host: HTMLElement, uri: string) {
  const image = host.querySelector('img[alt="Scan with Rainbow"]');
  expect(image).not.toBeNull();
  const call = renderQr.mock.calls.findIndex(([content]) => content === uri);
  expect(call).toBeGreaterThanOrEqual(0);
  expect(svgOf(image)).toBe(await renderQr.mock.results[call].value);
}

function installLinks(host: HTMLElement) {
  const group = host.querySelector('[role="group"][aria-label="Get Rainbow"]');
  return Array.from(group?.querySelectorAll('a') ?? []).map(link => ({
    text: text(link),
    href: link.getAttribute('href'),
    target: link.getAttribute('target'),
    rel: link.getAttribute('rel'),
  }));
}

const RAINBOW_INSTALL_LINKS = [
  {
    text: 'Chrome Web Store',
    href: 'https://chromewebstore.google.com/detail/rainbow',
    target: '_blank',
    rel: 'noopener noreferrer',
  },
  {
    text: 'Download',
    href: 'https://rainbow.me/download',
    target: '_blank',
    rel: 'noopener noreferrer',
  },
];

function mockClipboard() {
  return vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
}

function optionItems(host: HTMLElement) {
  return Array.from(host.querySelectorAll('li'));
}

function optionNamed(host: HTMLElement, name: string) {
  return optionItems(host).find(item => text(item.querySelector('button')).startsWith(name));
}

function liveRegion(host: HTMLElement) {
  return host.querySelector('[aria-live="polite"]');
}

function stepHeading(host: HTMLElement) {
  return liveRegion(host)?.querySelector('h1, h2, h3, h4, h5, h6');
}

function generatingQrFrameClass() {
  const frame = renderStatic(
    <WalletQrCode uri={URI} label="" />,
    createWalletTestStore({}).store
  ).firstElementChild;
  if (!frame?.className) {
    throw new Error('no QR frame');
  }
  return frame.className;
}

function qrPlaceholder(host: HTMLElement) {
  const frameClass = generatingQrFrameClass();
  return Array.from(host.querySelectorAll('div')).find(
    element => element.className === frameClass && element.childElementCount === 0
  );
}

describe('WalletDialog', () => {
  it('is a modal dialog labelled by its title', () => {
    const host = render({ modal: { step: 'list' } });
    const dialog = host.querySelector('[role="dialog"]');

    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    const titleId = dialog?.getAttribute('aria-labelledby');
    expect(titleId).toBeTruthy();
    expect(text(host.querySelector(`[id="${titleId}"]`))).toBe('Connect Wallet');
  });

  it('always offers Close, and Back on every step but the list', () => {
    const list = render({ modal: { step: 'list' } });
    const connecting = render({
      modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF },
    });

    expect(buttonNamed(list, 'Close')).toBeDefined();
    expect(buttonNamed(list, 'Back')).toBeUndefined();
    expect(buttonNamed(connecting, 'Close')).toBeDefined();
    expect(buttonNamed(connecting, 'Back')).toBeDefined();
  });

  describe('list step', () => {
    it('shows a spinner while the options load', () => {
      const host = render({ modal: { step: 'list' }, options: { status: 'loading', list: [] } });

      expect(host.querySelector('[role="progressbar"]')).not.toBeNull();
      expect(optionItems(host)).toHaveLength(0);
    });

    it('shows the load failure with a Reload button', () => {
      const host = render({ modal: { step: 'list' }, options: { status: 'failed', list: [] } });

      expect(text(host)).toContain(
        "Couldn't load wallet support. Check your connection or reload the page."
      );
      expect(buttonNamed(host, 'Reload')).toBeDefined();
      expect(host.querySelector('[role="progressbar"]')).toBeNull();
    });

    it('lists the options in selector order with the saved wallet first and marked Last used', () => {
      const host = render({
        modal: { step: 'list' },
        autoConnect: { mode: 'wallet', walletId: RAINBOW.id },
      });

      const names = optionItems(host).map(item => text(item.querySelector('button')));
      expect(names).toEqual(['Rainbow Last used', 'MetaMask Installed', 'WalletConnect']);
    });

    it('puts a saved Browser Wallet first and marks it Last used', () => {
      const host = render({
        modal: { step: 'list' },
        options: { status: 'ready', list: [METAMASK, WALLETCONNECT, BROWSER_WALLET] },
        autoConnect: { mode: 'wallet', walletId: BROWSER_WALLET.id },
      });

      const names = optionItems(host).map(item => text(item.querySelector('button')));
      expect(names).toEqual([
        'Browser Wallet Last used Installed',
        'MetaMask Installed',
        'WalletConnect',
      ]);
    });

    it('scrolls the options in the styled scroll area', () => {
      const host = render({ modal: { step: 'list' } });

      expect(optionItems(host)[0]?.closest('.scrollbar')).toBeTruthy();
    });

    it('keeps grouped options below the others behind a closed More wallets button', () => {
      const host = render({ modal: { step: 'list' }, options: GROUPED_OPTIONS });

      expect(buttonNamed(host, 'More wallets')?.getAttribute('aria-expanded')).toBe('false');
      expect(optionItems(host).map(item => text(item.querySelector('button')))).toEqual([
        'MetaMask Installed',
        'WalletConnect',
      ]);
    });

    it('shows no group button when no option is grouped', () => {
      const host = render({ modal: { step: 'list' } });

      expect(buttonNamed(host, 'More wallets')).toBeUndefined();
    });

    it('lists a saved grouped wallet first and outside the group, leaving out the emptied group', () => {
      const host = render({
        modal: { step: 'list' },
        options: GROUPED_OPTIONS,
        autoConnect: { mode: 'wallet', walletId: RAINBOW.id },
      });

      expect(optionItems(host).map(item => text(item.querySelector('button')))).toEqual([
        'Rainbow Last used',
        'MetaMask Installed',
        'WalletConnect',
      ]);
      expect(buttonNamed(host, 'More wallets')).toBeUndefined();
    });

    it('opens the group to list its options, and closes it again', async () => {
      const host = await renderLive({ modal: { step: 'list' }, options: GROUPED_OPTIONS });
      const toggle = buttonNamed(host, 'More wallets');

      await click(toggle);

      expect(toggle?.getAttribute('aria-expanded')).toBe('true');
      const group = host.querySelector(`[id="${toggle?.getAttribute('aria-controls')}"]`);
      expect(
        Array.from(group?.querySelectorAll('li') ?? []).map(item =>
          text(item.querySelector('button'))
        )
      ).toEqual(['Rainbow']);

      await click(toggle);

      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
      expect(optionNamed(host, 'Rainbow')).toBeUndefined();
    });

    it('marks nothing Last used without a saved wallet', () => {
      const host = render({ modal: { step: 'list' }, autoConnect: { mode: 'environment' } });

      expect(text(host)).not.toContain('Last used');
    });

    it('shows install links only for options that are not installed', () => {
      const installedWithLinks = {
        ...METAMASK,
        install: [{ store: 'chrome' as const, url: 'https://chromewebstore.google.com/mm' }],
      };
      const host = render({
        modal: { step: 'list' },
        options: { status: 'ready', list: [installedWithLinks, RAINBOW, WALLETCONNECT] },
      });

      expect(optionNamed(host, 'MetaMask')?.querySelectorAll('a')).toHaveLength(0);
      expect(optionNamed(host, 'WalletConnect')?.querySelectorAll('a')).toHaveLength(0);
      const links = Array.from(optionNamed(host, 'Rainbow')?.querySelectorAll('a') ?? []);
      expect(
        links.map(link => ({
          text: text(link),
          href: link.getAttribute('href'),
          target: link.getAttribute('target'),
          rel: link.getAttribute('rel'),
        }))
      ).toEqual([
        {
          text: 'Chrome Web Store',
          href: 'https://chromewebstore.google.com/detail/rainbow',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        {
          text: 'Download',
          href: 'https://rainbow.me/download',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      ]);
    });

    it('labels each store link for the app store and play store', () => {
      const host = render({
        modal: { step: 'list' },
        options: {
          status: 'ready',
          list: [
            {
              ...RAINBOW,
              install: [
                { store: 'app-store', url: 'https://apps.apple.com/rainbow' },
                { store: 'play-store', url: 'https://play.google.com/rainbow' },
              ],
            },
          ],
        },
      });

      const links = Array.from(optionNamed(host, 'Rainbow')?.querySelectorAll('a') ?? []);
      expect(links.map(text)).toEqual(['App Store', 'Google Play']);
    });

    it('renders each wallet icon with an empty alt next to its name text', () => {
      const host = render({ modal: { step: 'list' } });

      for (const option of [METAMASK, RAINBOW, WALLETCONNECT]) {
        const button = optionNamed(host, option.name)?.querySelector('button');
        const icon = button?.querySelector('img');
        expect(icon?.getAttribute('src')).toBe(option.icon);
        expect(icon?.getAttribute('alt')).toBe('');
        expect(text(button)).toContain(option.name);
      }
    });

    it('shows the rejected note naming the wallet in the live region', () => {
      const host = render({ modal: { step: 'list', rejected: RAINBOW_REF } });

      expect(text(liveRegion(host))).toBe('Request rejected in Rainbow');
    });

    it('shows no rejected note without a rejection', () => {
      const host = render({ modal: { step: 'list' } });

      expect(text(host)).not.toContain('Request rejected');
    });

    it('offers to forget the address when it is known but nothing is active', () => {
      const host = render({ modal: { step: 'list' }, address: ALICE, active: null });

      expect(buttonNamed(host, 'Forget this address')).toBeDefined();
    });

    it('does not offer to forget an address that is active', () => {
      const host = render({
        modal: { step: 'list' },
        address: ALICE,
        active: activeOn(METAMASK.id),
      });

      expect(buttonNamed(host, 'Forget this address')).toBeUndefined();
    });

    it('does not offer to forget when no address is known', () => {
      const host = render({ modal: { step: 'list' }, address: undefined, active: null });

      expect(buttonNamed(host, 'Forget this address')).toBeUndefined();
    });
  });

  describe('progress steps', () => {
    it('loading shows the loading text in the live region', () => {
      const host = render({ modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF } });

      expect(text(liveRegion(host))).toBe('Loading Rainbow…');
    });

    it('app-link shows the connecting text in the live region', () => {
      const host = render({
        modal: {
          step: 'app-link',
          requestId: 'r1',
          wallet: RAINBOW_REF,
          uri: 'wc:abc@2',
          link: 'rainbow://wc',
        },
      });

      expect(text(liveRegion(host))).toBe('Approve the connection in Rainbow');
    });

    it('qr shows the scan text in the live region', () => {
      const host = render({
        modal: { step: 'qr', requestId: 'r1', wallet: RAINBOW_REF, uri: 'wc:abc@2' },
      });

      expect(text(liveRegion(host))).toBe('Scan with Rainbow');
    });

    it('shows the wallet icon with an empty alt', () => {
      const host = render({ modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF } });

      const icons = Array.from(host.querySelectorAll('img'));
      expect(
        icons.map(icon => [icon.getAttribute('src'), icon.getAttribute('alt')])
      ).toContainEqual([RAINBOW.icon, '']);
    });

    it('offers no Retry or Reload', () => {
      const host = render({ modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF } });

      expect(buttonNamed(host, 'Retry')).toBeUndefined();
      expect(buttonNamed(host, 'Reload')).toBeUndefined();
    });
  });

  describe('connecting step', () => {
    const RAINBOW_MOBILE: WalletOption = { ...RAINBOW, connect: 'app-link' };

    function renderConnecting(option: WalletOption) {
      return render({
        options: { status: 'ready', list: [option] },
        modal: { step: 'connecting', requestId: 'r1', wallet: walletRef(option) },
      });
    }

    it.each([
      { option: RAINBOW, heading: 'Preparing QR code…' },
      { option: RAINBOW_MOBILE, heading: 'Preparing link…' },
    ])(
      'a $option.connect wallet shows $heading over a QR-sized placeholder',
      ({ option, heading }) => {
        const host = renderConnecting(option);

        expect(text(stepHeading(host))).toBe(heading);
        expect(text(liveRegion(host))).toBe(heading);
        expect(qrPlaceholder(host)).toBeDefined();
      }
    );

    it.each([METAMASK, BASE_ACCOUNT])(
      'a $connect wallet asks to approve the connection with no placeholder',
      option => {
        const host = renderConnecting(option);
        const heading = `Approve the connection in ${option.name}`;

        expect(text(stepHeading(host))).toBe(heading);
        expect(text(liveRegion(host))).toBe(heading);
        expect(qrPlaceholder(host)).toBeUndefined();
      }
    );
  });

  describe('qr step', () => {
    const QR: WalletState['modal'] = { step: 'qr', requestId: 'r1', wallet: RAINBOW_REF, uri: URI };

    it('shows the QR of the raw URI labelled Scan with the wallet', async () => {
      const host = await renderLive({ modal: QR });

      await expectQrOf(host, URI);
    });

    it('copies the raw URI and confirms it', async () => {
      const writeText = mockClipboard();
      const host = await renderLive({ modal: QR });

      const copy = buttonNamed(host, 'Copy link');
      expect(copy).toBeDefined();
      await click(copy);

      expect(writeText.mock.calls).toEqual([[URI]]);
      expect(buttonNamed(host, 'Copied')).toBeDefined();
      expect(buttonNamed(host, 'Copy link')).toBeUndefined();
    });

    it('links to the web app in a new tab when there is a web link', () => {
      const host = render({ modal: { ...QR, webLink: WEB_LINK } });

      const link = linkNamed(host, 'Open Rainbow web app');
      expect(link?.getAttribute('href')).toBe(WEB_LINK);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('has no web app link without a web link', () => {
      const host = render({ modal: QR });

      expect(text(host)).not.toContain('web app');
    });

    it('shows the install links of a wallet that is not installed', () => {
      const host = render({ modal: QR });

      expect(installLinks(host)).toEqual(RAINBOW_INSTALL_LINKS);
    });
  });

  describe('app-link step', () => {
    const APP: WalletState['modal'] = {
      step: 'app-link',
      requestId: 'r1',
      wallet: RAINBOW_REF,
      uri: URI,
      link: APP_LINK,
    };

    it('opens the wallet through a link to the app link', () => {
      const host = render({ modal: APP });

      const link = linkNamed(host, 'Open Rainbow');
      expect(link?.getAttribute('href')).toBe(APP_LINK);
      expect(link?.hasAttribute('target')).toBe(false);
    });

    it('copies the raw URI, not the app link', async () => {
      const writeText = mockClipboard();
      const host = await renderLive({ modal: APP });

      const copy = buttonNamed(host, 'Copy link');
      expect(copy).toBeDefined();
      await click(copy);

      expect(writeText.mock.calls).toEqual([[URI]]);
      expect(buttonNamed(host, 'Copied')).toBeDefined();
    });

    it('shows the QR of the raw URI for another device', async () => {
      const host = await renderLive({ modal: APP });

      await expectQrOf(host, URI);
      expect(renderQr.mock.calls.map(([content]) => content)).not.toContain(APP_LINK);
    });

    it('shows the install links of a wallet that is not installed', () => {
      const host = render({ modal: APP });

      expect(installLinks(host)).toEqual(RAINBOW_INSTALL_LINKS);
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
        const host = await renderLive({ modal: APP });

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
    const MESSAGES: Record<WalletErrorKind, string> = {
      'load-failed': "Couldn't load Rainbow",
      'pending-request': 'Open Rainbow to finish the pending request',
      expired: 'The QR code expired',
      'no-accounts': "Rainbow didn't share any accounts",
      unsupported: 'Switch the network in Rainbow',
      unknown: 'Connection failed',
    };

    it.each(Object.entries(MESSAGES) as [WalletErrorKind, string][])(
      'error %s shows its message with the detail as secondary text',
      (error, message) => {
        const host = render({
          modal: {
            step: 'error',
            requestId: 'r1',
            wallet: RAINBOW_REF,
            error,
            detail: 'User denied',
          },
        });

        expect(text(liveRegion(host))).toBe(`${message} User denied`);
      }
    );

    it('switch-chain-error shows its message with the detail', () => {
      const host = render({
        modal: {
          step: 'switch-chain-error',
          wallet: RAINBOW_REF,
          error: 'unsupported',
          detail: 'Chain not configured',
        },
      });

      expect(text(liveRegion(host))).toBe('Switch the network in Rainbow Chain not configured');
    });

    it('shows no detail text when there is none', () => {
      const host = render({
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'no-accounts' },
      });

      expect(text(liveRegion(host))).toBe("Rainbow didn't share any accounts");
    });

    it('offers Retry, Back and Close for connect errors', () => {
      const host = render({
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'unknown' },
      });

      expect(buttonNamed(host, 'Retry')).toBeDefined();
      expect(buttonNamed(host, 'Back')).toBeDefined();
      expect(buttonNamed(host, 'Close')).toBeDefined();
    });

    it('offers Back and Close but no Retry for switch-chain errors', () => {
      const host = render({
        modal: { step: 'switch-chain-error', wallet: RAINBOW_REF, error: 'unknown' },
      });

      expect(buttonNamed(host, 'Retry')).toBeUndefined();
      expect(buttonNamed(host, 'Back')).toBeDefined();
      expect(buttonNamed(host, 'Close')).toBeDefined();
    });

    it('offers Reload for load-failed', () => {
      const host = render({
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'load-failed' },
      });

      expect(buttonNamed(host, 'Reload')).toBeDefined();
      expect(buttonNamed(host, 'Retry')).toBeDefined();
    });

    it.each(['pending-request', 'expired', 'no-accounts', 'unsupported', 'unknown'] as const)(
      'offers no Reload for %s',
      error => {
        const host = render({
          modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error },
        });

        expect(buttonNamed(host, 'Reload')).toBeUndefined();
      }
    );
  });
});
