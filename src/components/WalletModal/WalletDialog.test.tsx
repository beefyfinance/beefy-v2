// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { WalletErrorKind } from '../../features/data/apis/wallet/connection-types.ts';
import type { WalletState } from '../../features/data/reducers/wallet/wallet-types.ts';
import { WalletDialog } from './WalletDialog.tsx';
import {
  ALICE,
  activeOn,
  BROWSER_WALLET,
  buttonNamed,
  createWalletTestStore,
  METAMASK,
  RAINBOW,
  renderStatic,
  text,
  WALLETCONNECT,
  walletRef,
} from './wallet-modal.test-helper.tsx';

const RAINBOW_REF = walletRef(RAINBOW);

function render(wallet: Partial<WalletState>) {
  return renderStatic(<WalletDialog />, createWalletTestStore(wallet).store);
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

    it.each(['connecting', 'qr', 'app-link'] as const)(
      '%s shows the connecting text in the live region',
      step => {
        const modal: WalletState['modal'] =
          step === 'connecting'
            ? { step, requestId: 'r1', wallet: RAINBOW_REF }
            : step === 'qr'
              ? { step, requestId: 'r1', wallet: RAINBOW_REF, uri: 'wc:abc@2' }
              : {
                  step,
                  requestId: 'r1',
                  wallet: RAINBOW_REF,
                  uri: 'wc:abc@2',
                  link: 'rainbow://wc',
                };
        const host = render({ modal });

        expect(text(liveRegion(host))).toBe('Approve the connection in Rainbow');
        expect(host.querySelectorAll('a')).toHaveLength(0);
      }
    );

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
