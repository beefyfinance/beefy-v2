import type { DiscoveredWallet } from './discovery-types.ts';
import { detectInjectedWallets } from './injected.ts';
import type { ValidAnnouncement } from './validate.ts';
import { validateAnnouncement } from './validate.ts';

const POLL_INTERVAL_MS = 200;
const POLL_DURATION_MS = 3000;

type DiscoveryListener = (wallets: DiscoveredWallet[]) => void;

export type Discovery = {
  start(): void;
  subscribe(listener: DiscoveryListener): void;
};

export function createDiscovery(): Discovery {
  const announced = new Map<string, ValidAnnouncement>();
  const listeners: DiscoveryListener[] = [];
  let injected: DiscoveredWallet[] = [];
  let wallets: DiscoveredWallet[] = [];

  const update = () => {
    const next = mergeWallets(
      Array.from(announced.values(), ({ wallet }) => wallet),
      injected
    );
    if (!sameWallets(wallets, next)) {
      wallets = next;
      for (const listener of listeners) {
        listener(wallets);
      }
    }
  };

  const onAnnounce = (event: Event) => {
    const announcement = validateAnnouncement('detail' in event ? event.detail : undefined);
    if (announcement && announced.get(announcement.wallet.id)?.uuid !== announcement.uuid) {
      announced.set(announcement.wallet.id, announcement);
      update();
    }
  };

  const detect = () => {
    injected = detectInjectedWallets();
    update();
  };

  return {
    start() {
      window.addEventListener('eip6963:announceProvider', onAnnounce);
      window.addEventListener('ethereum#initialized', detect);
      window.dispatchEvent(new Event('eip6963:requestProvider'));
      detect();
      const interval = setInterval(detect, POLL_INTERVAL_MS);
      setTimeout(() => clearInterval(interval), POLL_DURATION_MS);
    },
    subscribe(listener) {
      listeners.push(listener);
      listener(wallets);
    },
  };
}

function mergeWallets(
  announced: DiscoveredWallet[],
  injected: DiscoveredWallet[]
): DiscoveredWallet[] {
  const announcedRdns = new Set(announced.map(wallet => wallet.rdns));
  const providers = new Set<unknown>();
  const ids = new Set<string>();
  const merged: DiscoveredWallet[] = [];

  for (const wallet of [...announced, ...injected]) {
    const rdnsAnnounced =
      wallet.source === 'injected' && wallet.rdns !== undefined && announcedRdns.has(wallet.rdns);
    if (!rdnsAnnounced && !providers.has(wallet.provider) && !ids.has(wallet.id)) {
      providers.add(wallet.provider);
      ids.add(wallet.id);
      merged.push(wallet);
    }
  }

  return merged;
}

function sameWallets(a: DiscoveredWallet[], b: DiscoveredWallet[]): boolean {
  return a.length === b.length && a.every((wallet, i) => sameWallet(wallet, b[i]));
}

function sameWallet(a: DiscoveredWallet, b: DiscoveredWallet): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.icon === b.icon &&
    a.rdns === b.rdns &&
    a.source === b.source &&
    a.provider === b.provider
  );
}
