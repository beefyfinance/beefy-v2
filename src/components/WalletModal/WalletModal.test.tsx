// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  doDisconnectWallet,
  walletConnectTo,
  walletModalBack,
  walletModalClose,
} from '../../features/data/actions/wallet.ts';
import type { IWalletConnectionApi } from '../../features/data/apis/wallet/connection-types.ts';
import {
  walletConnectProgress,
  walletModalOpened,
} from '../../features/data/reducers/wallet/wallet.ts';
import type { WalletState } from '../../features/data/reducers/wallet/wallet-types.ts';
import WalletModal from './WalletModal.tsx';
import {
  ALICE,
  buttonNamed,
  click,
  createFakeWalletApi,
  createWalletTestStore,
  flush,
  mount,
  PHONE_WIDTH,
  pressEscape,
  RAINBOW,
  text,
  walletRef,
} from './wallet-modal.test-helper.tsx';

const { getWalletConnectionApi } = vi.hoisted(() => ({
  getWalletConnectionApi: vi.fn<() => Promise<IWalletConnectionApi>>(),
}));

vi.mock('../../features/data/apis/instances.ts', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getWalletConnectionApi,
}));

const RAINBOW_REF = walletRef(RAINBOW);

let api: ReturnType<typeof createFakeWalletApi>;
let mounted: Awaited<ReturnType<typeof mount>> | undefined;

beforeEach(() => {
  api = createFakeWalletApi();
  getWalletConnectionApi.mockReset();
  getWalletConnectionApi.mockResolvedValue(api as unknown as IWalletConnectionApi);
});

afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function open(wallet: Partial<WalletState>, breakpoints?: typeof PHONE_WIDTH) {
  const test = createWalletTestStore(wallet);
  mounted = await mount(<WalletModal />, test.store, breakpoints);
  return test;
}

function dialog() {
  const element = document.querySelector('[role="dialog"], [role="alertdialog"]');
  if (!(element instanceof HTMLElement)) {
    throw new Error('no dialog');
  }
  return element;
}

function title() {
  return document.getElementById(dialog().getAttribute('aria-labelledby') ?? '');
}

function optionButton(name: string) {
  return Array.from(dialog().querySelectorAll('li button')).find(button =>
    text(button).startsWith(name)
  );
}

function modal(test: ReturnType<typeof createWalletTestStore>) {
  return test.store.getState().user.wallet.modal;
}

describe('WalletModal', () => {
  describe('actions', () => {
    it('clicking an option dispatches walletConnectTo with its id', async () => {
      const test = await open({ modal: { step: 'list' } });

      await click(optionButton('Rainbow'));

      expect(test.dispatched(walletConnectTo.pending).map(action => action.meta.arg)).toEqual([
        { walletId: RAINBOW.id },
      ]);
      expect(api.connect).toHaveBeenCalledWith(RAINBOW.id, expect.any(String));
    });

    it('Close dispatches walletModalClose, which cancels the pending request', async () => {
      const test = await open({
        modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF },
      });

      await click(buttonNamed(dialog(), 'Close'));

      expect(test.dispatched(walletModalClose.pending)).toHaveLength(1);
      expect(api.cancel).toHaveBeenCalledWith('r1');
      expect(modal(test)).toEqual({ step: 'closed' });
    });

    it.each(['Back to wallet list', 'Use a different wallet'])(
      '%s dispatches walletModalBack, which cancels the pending request',
      async name => {
        const test = await open({
          modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF },
        });

        await click(buttonNamed(dialog(), name));

        expect(test.dispatched(walletModalBack.pending)).toHaveLength(1);
        expect(api.cancel).toHaveBeenCalledWith('r1');
        expect(modal(test)).toEqual({ step: 'list' });
      }
    );

    it('Use a different wallet goes back to the list from an error', async () => {
      const test = await open({
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'unknown' },
      });

      await click(buttonNamed(dialog(), 'Use a different wallet'));

      expect(test.dispatched(walletModalBack.pending)).toHaveLength(1);
      expect(modal(test)).toEqual({ step: 'list' });
    });

    it('Done closes a network error', async () => {
      const test = await open({
        active: { walletId: RAINBOW.id, address: ALICE, networkChainId: 1, chainId: 'ethereum' },
        modal: {
          step: 'switch-chain-error',
          wallet: RAINBOW_REF,
          chainId: 'bsc',
          error: 'unknown',
        },
      });

      await click(buttonNamed(dialog(), 'Done'));

      expect(test.dispatched(walletModalClose.pending)).toHaveLength(1);
      expect(modal(test)).toEqual({ step: 'closed' });
    });

    it('Try again dispatches walletConnectTo for the failed wallet', async () => {
      const test = await open({
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'unknown' },
      });

      await click(buttonNamed(dialog(), 'Try again'));

      expect(test.dispatched(walletConnectTo.pending).map(action => action.meta.arg)).toEqual([
        { walletId: RAINBOW.id },
      ]);
    });

    it('Reload reloads the page', async () => {
      const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined);
      await open({
        modal: { step: 'error', requestId: 'r1', wallet: RAINBOW_REF, error: 'load-failed' },
      });

      await click(buttonNamed(dialog(), 'Reload page'));

      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('Forget address dispatches doDisconnectWallet', async () => {
      const test = await open({ modal: { step: 'list' }, address: ALICE, active: null });

      await click(buttonNamed(dialog(), 'Forget address'));

      expect(test.dispatched(doDisconnectWallet.pending)).toHaveLength(1);
      expect(test.store.getState().user.wallet.address).toBeUndefined();
    });

    it('clicking the backdrop dispatches walletModalClose', async () => {
      const test = await open({
        modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF },
      });
      const backdrop = dialog().parentElement?.parentElement;

      await click(backdrop);

      expect(test.dispatched(walletModalClose.pending)).toHaveLength(1);
      expect(api.cancel).toHaveBeenCalledWith('r1');
    });
  });

  describe('more wallets', () => {
    const GROUPED_OPTIONS: WalletState['options'] = {
      status: 'ready',
      list: [{ ...RAINBOW, group: 'more' }],
      platform: 'desktop',
    };

    it('stays open after picking a wallet from it and coming back to the list', async () => {
      const test = await open({ modal: { step: 'list' }, options: GROUPED_OPTIONS });
      await click(buttonNamed(dialog(), 'More wallets'));
      await click(optionButton('Rainbow'));

      const current = modal(test);
      const requestId = 'requestId' in current ? current.requestId : '';
      await act(async () => {
        test.store.dispatch(walletConnectProgress({ requestId, stage: { stage: 'rejected' } }));
      });
      await flush();

      expect(modal(test).step).toBe('list');
      expect(buttonNamed(dialog(), 'More wallets')).toBeUndefined();
      expect(optionButton('Rainbow')).toBeDefined();
    });

    it('collapses again when the modal closes', async () => {
      const test = await open({ modal: { step: 'list' }, options: GROUPED_OPTIONS });
      await click(buttonNamed(dialog(), 'More wallets'));

      await click(buttonNamed(dialog(), 'Close'));
      await act(async () => {
        test.store.dispatch(walletModalOpened());
      });
      await flush();

      expect(buttonNamed(dialog(), 'More wallets')?.getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('bottom sheet', () => {
    it('can be swiped closed on a narrow screen, from the handle or the header', async () => {
      await open({ modal: { step: 'list' } }, PHONE_WIDTH);

      expect(document.querySelector('[data-drawer-handle]')).not.toBeNull();
      expect(dialog().querySelector('header')?.hasAttribute('data-drag-handle')).toBe(true);
    });

    it('has no handle in the centred modal', async () => {
      await open({ modal: { step: 'list' } });

      expect(document.querySelector('[data-drawer-handle]')).toBeNull();
    });
  });

  describe('keyboard', () => {
    it('Escape from a focused button inside dispatches walletModalClose once', async () => {
      const test = await open({ modal: { step: 'list' } });
      const button = optionButton('Rainbow') as HTMLElement;
      button.focus();

      await pressEscape(button);

      expect(test.dispatched(walletModalClose.pending)).toHaveLength(1);
      expect(modal(test)).toEqual({ step: 'closed' });
    });

    it('Escape from the step heading dispatches walletModalClose once', async () => {
      const test = await open({
        modal: { step: 'connecting', requestId: 'r1', wallet: RAINBOW_REF },
      });

      await pressEscape(document.activeElement);

      expect(test.dispatched(walletModalClose.pending)).toHaveLength(1);
      expect(api.cancel).toHaveBeenCalledWith('r1');
    });
  });

  describe('focus', () => {
    it('moves focus to the title on open', async () => {
      await open({ modal: { step: 'list' } });

      expect(document.activeElement).toBe(title());
    });

    it('moves focus to the new step heading on each step change', async () => {
      const test = await open({ modal: { step: 'list' } });

      await click(optionButton('Rainbow'));
      expect(dialog().contains(document.activeElement)).toBe(true);
      expect(document.activeElement?.tagName).toMatch(/^H\d$/);
      expect(text(document.activeElement)).toBe('Loading Rainbow…');

      const current = modal(test);
      const requestId = 'requestId' in current ? current.requestId : '';
      await act(async () => {
        test.store.dispatch(walletConnectProgress({ requestId, stage: { stage: 'connecting' } }));
      });
      await flush();
      expect(document.activeElement?.tagName).toMatch(/^H\d$/);
      expect(text(document.activeElement)).toBe('Scan with Rainbow');

      await act(async () => {
        test.store.dispatch(
          walletConnectProgress({ requestId, stage: { stage: 'qr', uri: 'wc:abc@2' } })
        );
      });
      await flush();
      expect(document.activeElement?.tagName).toMatch(/^H\d$/);
      expect(text(document.activeElement)).toBe('Scan with Rainbow');

      await act(async () => {
        test.store.dispatch(walletConnectProgress({ requestId, stage: { stage: 'rejected' } }));
      });
      await flush();
      expect(document.activeElement).toBe(title());
    });

    it.each([
      { stage: { stage: 'qr', uri: 'wc:abc@2' }, heading: 'Scan with Rainbow' },
      {
        stage: { stage: 'app-link', uri: 'wc:abc@2', link: 'rainbow://wc?uri=wc%3Aabc%402' },
        heading: 'Approve in Rainbow',
      },
    ] as const)(
      'moves focus to the step heading on entering $stage.stage',
      async ({ stage, heading }) => {
        const test = await open({
          modal: { step: 'loading', requestId: 'r1', wallet: RAINBOW_REF },
        });
        expect(text(document.activeElement)).toBe('Loading Rainbow…');

        await act(async () => {
          test.store.dispatch(walletConnectProgress({ requestId: 'r1', stage }));
        });
        await flush();

        expect(modal(test).step).toBe(stage.stage);
        expect(dialog().contains(document.activeElement)).toBe(true);
        expect(document.activeElement?.tagName).toMatch(/^H\d$/);
        expect(text(document.activeElement)).toBe(heading);
      }
    );

    it('returns focus to the element that had it before opening when it closes', async () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();

      await open({ modal: { step: 'list' } });
      expect(document.activeElement).not.toBe(opener);

      await click(buttonNamed(dialog(), 'Close'));

      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
  });
});
