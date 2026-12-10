import type { Middleware, UnknownAction } from '@reduxjs/toolkit';
import { configureStore } from '@reduxjs/toolkit';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { Provider } from 'react-redux';
import { vi } from 'vitest';
import type { IWalletConnectionApi } from '../../features/data/apis/wallet/connection-types.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { ChainEntity } from '../../features/data/entities/chain.ts';
import type { LoaderStateFulfilled } from '../../features/data/reducers/data-loader-types.ts';
import { rootReducer } from '../../features/data/reducers/reducers.ts';
import type { WalletRef, WalletState } from '../../features/data/reducers/wallet/wallet-types.ts';
import type { BeefyState } from '../../features/data/store/types.ts';
import { BreakpointContext } from '../../hooks/useBreakpoints.ts';
import { i18n } from '../../i18n.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const ALICE = '0xaaaa00000000000000000000000000000000000a';

export const METAMASK: WalletOption = {
  id: 'eip6963:io.metamask',
  name: 'MetaMask',
  icon: 'data:image/png;base64,bWV0YW1hc2s=',
  connect: 'external',
  installed: true,
  install: [],
  providedByEnvironment: true,
};

export const RAINBOW: WalletOption = {
  id: 'wc:rainbow',
  name: 'Rainbow',
  icon: '/wallets/rainbow.svg',
  connect: 'qr',
  installed: false,
  install: [{ store: 'chrome', url: 'https://chromewebstore.google.com/detail/rainbow' }],
  providedByEnvironment: false,
};

export const WALLETCONNECT: WalletOption = {
  id: 'wc:walletconnect',
  name: 'WalletConnect',
  icon: '/wallets/walletconnect.svg',
  connect: 'qr',
  installed: false,
  install: [],
  providedByEnvironment: false,
  anyWallet: true,
};

export const BROWSER_WALLET: WalletOption = {
  id: 'injected:browser',
  name: 'Browser Wallet',
  icon: '/wallets/browser-wallet.svg',
  connect: 'external',
  installed: true,
  install: [],
  providedByEnvironment: true,
};

export const BASE_ACCOUNT: WalletOption = {
  id: 'baseAccount',
  name: 'Base Account',
  icon: '/wallets/base-account.svg',
  connect: 'popup',
  installed: false,
  install: [],
  providedByEnvironment: false,
};

export function walletRef({ id, name, icon }: WalletOption): WalletRef {
  return { id, name, icon };
}

export const OPTIONS_READY: WalletState['options'] = {
  status: 'ready',
  list: [METAMASK, RAINBOW, WALLETCONNECT],
  platform: 'desktop',
};

export type TestChain = Pick<ChainEntity, 'id' | 'name' | 'networkChainId'>;

export const ETHEREUM: TestChain = { id: 'ethereum', name: 'Ethereum', networkChainId: 1 };
export const BSC: TestChain = { id: 'bsc', name: 'BNB Chain', networkChainId: 56 };

const FULFILLED: LoaderStateFulfilled = {
  status: 'fulfilled',
  error: null,
  lastDispatched: { timestamp: 1, requestId: 'fixture' },
  lastFulfilled: { timestamp: 1, requestId: 'fixture' },
  lastRejected: undefined,
};

export function activeOn(
  walletId: string,
  chainId: ChainEntity['id'] | null = 'ethereum'
): WalletState['active'] {
  return { walletId, address: ALICE, networkChainId: 1, chainId };
}

export function createFakeWalletApi() {
  return {
    reconnect: vi.fn(async () => {}),
    connect: vi.fn<(walletId: string, requestId: string) => void>(),
    cancel: vi.fn<(requestId: string) => void>(),
    disconnect: vi.fn(async (_walletId: string) => {}),
    switchChain: vi.fn(async (_chainId: string) => {}),
    getConnectedViemClient: vi.fn(),
    withProviderWrapper: vi.fn(),
  } satisfies Record<keyof IWalletConnectionApi, unknown>;
}

export function createWalletTestStore(
  wallet: Partial<WalletState>,
  { chains = [] }: { chains?: TestChain[] } = {}
) {
  const actions: UnknownAction[] = [];
  const recorder: Middleware = () => next => action => {
    actions.push(action as UnknownAction);
    return next(action);
  };
  const initial = rootReducer(undefined, { type: '@@test/init' });
  const address = wallet.address?.toLowerCase();
  const state: BeefyState = {
    ...initial,
    entities: {
      ...initial.entities,
      chains: {
        ...initial.entities.chains,
        byId: Object.fromEntries(chains.map(chain => [chain.id, chain])),
        allIds: chains.map(({ id }) => id),
        chainIdByNetworkChainId: Object.fromEntries(
          chains.map(({ id, networkChainId }) => [networkChainId, id])
        ),
      },
    } as BeefyState['entities'],
    user: {
      ...initial.user,
      wallet: { ...initial.user.wallet, options: OPTIONS_READY, ...wallet },
      resolver: {
        ...initial.user.resolver,
        byAddress: address ? { [address]: { status: 'rejected', error: { message: 'none' } } } : {},
      },
    },
    ui: {
      ...initial.ui,
      dataLoader: {
        ...initial.ui.dataLoader,
        global: { ...initial.ui.dataLoader.global, wallet: FULFILLED },
      },
    },
  };
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: state as unknown as Record<string, never>,
    middleware: getDefault =>
      getDefault({ serializableCheck: false, immutableCheck: false }).concat(recorder),
  });

  const dispatched = <A extends UnknownAction>(matcher: {
    match: (action: unknown) => action is A;
  }) => actions.filter((action): action is A => matcher.match(action));

  return { store, actions, dispatched };
}

export type WalletTestStore = ReturnType<typeof createWalletTestStore>['store'];

export const DESKTOP_WIDTH = { xs: true, sm: true, md: true, lg: true, xl: false };
export const PHONE_WIDTH = { xs: true, sm: false, md: false, lg: false, xl: false };

type Breakpoints = typeof DESKTOP_WIDTH;

function withProviders(tree: ReactNode, store: WalletTestStore, breakpoints: Breakpoints) {
  return (
    <Provider store={store}>
      <I18nextProvider i18n={i18n}>
        <BreakpointContext.Provider value={breakpoints}>{tree}</BreakpointContext.Provider>
      </I18nextProvider>
    </Provider>
  );
}

export function renderStatic(tree: ReactNode, store: WalletTestStore): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToString(withProviders(tree, store, DESKTOP_WIDTH));
  return host;
}

export async function flush() {
  await act(async () => {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
  });
}

export async function mount(
  tree: ReactNode,
  store: WalletTestStore,
  breakpoints: Breakpoints = DESKTOP_WIDTH
) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(withProviders(tree, store, breakpoints));
  });
  await flush();
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

export async function click(element: Element | null | undefined) {
  if (!(element instanceof HTMLElement)) {
    throw new Error('nothing to click');
  }
  await act(async () => {
    element.click();
  });
  await flush();
}

export async function pressEscape(element: Element | null | undefined) {
  if (!(element instanceof HTMLElement)) {
    throw new Error('nothing to press Escape on');
  }
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  await flush();
}

/** text nodes joined by spaces, so adjacent elements read as separate words */
export function text(element: Element | null | undefined): string {
  if (!element) {
    return '';
  }
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) {
    parts.push(walker.currentNode.textContent ?? '');
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function buttonNamed(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find(
    button => button.getAttribute('aria-label') === name || text(button) === name
  );
}

export function linkNamed(root: ParentNode, name: string): HTMLAnchorElement | undefined {
  return Array.from(root.querySelectorAll('a')).find(link => text(link) === name);
}

const SVG_DATA_URL = 'data:image/svg+xml,';

export function svgOf(image: Element | null | undefined): string | undefined {
  const src = image?.getAttribute('src');
  return src?.startsWith(SVG_DATA_URL)
    ? decodeURIComponent(src.slice(SVG_DATA_URL.length))
    : undefined;
}
