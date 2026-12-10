// @vitest-environment happy-dom
import { act, Component, type ComponentType, lazy, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { walletModalOpened } from '../../features/data/reducers/wallet/wallet.ts';
import { WalletModalLoader } from './WalletModalLoader.tsx';
import {
  createWalletTestStore,
  flush,
  mount,
  text,
  type WalletTestStore,
} from './wallet-modal.test-helper.tsx';

type ModalModule = { default: ComponentType };

function StubModal() {
  return <p>wallet modal</p>;
}

class RecordingBoundary extends Component<
  { children: ReactNode; onError: (error: unknown) => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? <p>app error</p> : this.props.children;
  }
}

let mounted: Awaited<ReturnType<typeof mount>> | undefined;
let warn: MockInstance<Console['warn']>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

function mountApp(
  component: ComponentType,
  store: WalletTestStore,
  onError: (error: unknown) => void = () => undefined
) {
  return mount(
    <RecordingBoundary onError={onError}>
      <p>app</p>
      <WalletModalLoader component={component} />
    </RecordingBoundary>,
    store
  );
}

async function openModal(store: WalletTestStore) {
  await act(async () => {
    store.dispatch(walletModalOpened());
  });
  await flush();
}

describe('WalletModalLoader', () => {
  it('neither loads nor renders the modal while it is closed', async () => {
    const load = vi.fn(async (): Promise<ModalModule> => ({ default: StubModal }));
    const test = createWalletTestStore({ modal: { step: 'closed' } });

    mounted = await mountApp(lazy(load), test.store);

    expect(load).not.toHaveBeenCalled();
    expect(text(mounted.container)).toBe('app');
  });

  it('loads and renders the modal once it opens', async () => {
    const load = vi.fn(async (): Promise<ModalModule> => ({ default: StubModal }));
    const test = createWalletTestStore({ modal: { step: 'closed' } });
    mounted = await mountApp(lazy(load), test.store);

    await openModal(test.store);

    expect(load).toHaveBeenCalledTimes(1);
    expect(text(mounted.container)).toBe('app wallet modal');
  });

  it('lets a rejected chunk reach the surrounding error boundary without a wallet warning', async () => {
    const error = new Error('chunk missing');
    const load = vi.fn((): Promise<ModalModule> => Promise.reject(error));
    const caught: unknown[] = [];
    const test = createWalletTestStore({ modal: { step: 'closed' } });
    mounted = await mountApp(lazy(load), test.store, caught.push.bind(caught));

    await openModal(test.store);

    expect(caught).toEqual([error]);
    expect(text(mounted.container)).toBe('app error');
    expect(warn.mock.calls.filter(([message]) => String(message).startsWith('[wallet]'))).toEqual(
      []
    );
  });
});
