// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askForWalletConnection,
  doDisconnectWallet,
} from '../../../../features/data/actions/wallet.ts';
import type { IWalletConnectionApi } from '../../../../features/data/apis/wallet/connection-types.ts';
import type { WalletState } from '../../../../features/data/reducers/wallet/wallet-types.ts';
import iconUnsupportedChain from '../../../../images/icons/navigation/unsuported-chain.svg';
import {
  ALICE,
  activeOn,
  click,
  createFakeWalletApi,
  createWalletTestStore,
  METAMASK,
  mount,
  text,
} from '../../../WalletModal/wallet-modal.test-helper.tsx';
import WalletContainer from './WalletContainer.tsx';

const { getWalletConnectionApi } = vi.hoisted(() => ({
  getWalletConnectionApi: vi.fn<() => Promise<IWalletConnectionApi>>(),
}));

vi.mock('../../../../features/data/apis/instances.ts', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getWalletConnectionApi,
}));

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
  vi.restoreAllMocks();
});

async function render(wallet: Partial<WalletState>) {
  const test = createWalletTestStore(wallet);
  mounted = await mount(<WalletContainer />, test.store);
  const button = mounted.container.querySelector('button');
  return { ...test, button };
}

describe('WalletContainer', () => {
  it('shows Reconnecting… while reconnecting', async () => {
    const { button } = await render({
      address: ALICE,
      active: null,
      reconnect: { status: 'pending', walletId: METAMASK.id },
    });

    expect(text(button)).toBe('Reconnecting…');
  });

  it('shows the short address once the reconnect is over', async () => {
    const { button } = await render({
      address: ALICE,
      active: null,
      reconnect: { status: 'idle' },
    });

    expect(text(button)).toBe('0xAa...000A');
  });

  it('shows the unsupported-chain icon when the active chain is not supported', async () => {
    const { button } = await render({ address: ALICE, active: activeOn(METAMASK.id, null) });

    const icons = Array.from(button?.querySelectorAll('img') ?? []);
    expect(icons.map(icon => icon.getAttribute('src'))).toEqual([iconUnsupportedChain]);
  });

  it('shows no unsupported-chain icon on a supported chain', async () => {
    const { button } = await render({ address: ALICE, active: activeOn(METAMASK.id) });

    const icons = Array.from(button?.querySelectorAll('img') ?? []);
    expect(icons).toHaveLength(1);
    expect(icons[0].getAttribute('src')).not.toBe(iconUnsupportedChain);
  });

  it('disconnects when a connection is active', async () => {
    const test = await render({ address: ALICE, active: activeOn(METAMASK.id) });

    await click(test.button);

    expect(test.dispatched(doDisconnectWallet.pending)).toHaveLength(1);
    expect(test.dispatched(askForWalletConnection.pending)).toHaveLength(0);
    expect(api.disconnect).toHaveBeenCalledWith(METAMASK.id);
  });

  it('opens the modal rather than disconnecting when an address is known but nothing is active', async () => {
    const test = await render({ address: ALICE, active: null });

    await click(test.button);

    expect(test.dispatched(askForWalletConnection.pending)).toHaveLength(1);
    expect(test.dispatched(doDisconnectWallet.pending)).toHaveLength(0);
    expect(test.store.getState().user.wallet.modal).toEqual({ step: 'list' });
    expect(test.store.getState().user.wallet.address).toBe(ALICE);
  });

  it('opens the modal when no address is known', async () => {
    const test = await render({ address: undefined, active: null });

    await click(test.button);

    expect(test.dispatched(askForWalletConnection.pending)).toHaveLength(1);
    expect(test.dispatched(doDisconnectWallet.pending)).toHaveLength(0);
    expect(test.store.getState().user.wallet.modal).toEqual({ step: 'list' });
  });
});
