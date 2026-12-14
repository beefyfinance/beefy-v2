// @vitest-environment happy-dom

import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Discovery } from './discovery.ts';
import { createDiscovery } from './discovery.ts';
import type { DiscoveredWallet } from './discovery-types.ts';

type FakeProvider = ReturnType<typeof fakeProvider>;
type Announcement = { rdns: string; name: string; provider: FakeProvider; uuid?: string };
type Listener = Mock<(wallets: DiscoveredWallet[]) => void>;

const globals = window as unknown as Record<string, unknown>;
const UUID = '350670db-19fa-4704-a166-e52e178b59d2';
const NEW_UUID = 'b3a1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;
const windowListeners: [string, EventListener][] = [];

function fakeProvider(flags: Record<string, unknown> = {}) {
  return { request: vi.fn(), on: vi.fn(), ...flags };
}

function rabby(): Announcement {
  return { rdns: 'io.rabby', name: 'Rabby', provider: fakeProvider() };
}

function metamask(): Announcement {
  return { rdns: 'io.metamask', name: 'MetaMask', provider: fakeProvider() };
}

function listen(type: string, listener: EventListener) {
  window.addEventListener(type, listener);
  windowListeners.push([type, listener]);
}

function announce({ rdns, name, provider, uuid = UUID }: Announcement) {
  window.dispatchEvent(
    new CustomEvent('eip6963:announceProvider', {
      detail: { info: { uuid, name, icon: ICON, rdns }, provider },
    })
  );
}

function answerRequests(...announcements: Announcement[]) {
  listen('eip6963:requestProvider', () => announcements.forEach(announce));
}

function announced({ rdns, name, provider }: Announcement) {
  return { id: `eip6963:${rdns}`, name, icon: ICON, rdns, provider, source: 'eip6963' };
}

function startedDiscovery(): Discovery {
  const discovery = createDiscovery();
  discovery.start();
  return discovery;
}

function subscribe(discovery: Discovery): Listener {
  const listener: Listener = vi.fn();
  discovery.subscribe(listener);
  return listener;
}

function latest(listener: Listener) {
  return listener.mock.lastCall?.[0];
}

function latestIds(listener: Listener) {
  return latest(listener)?.map(wallet => wallet.id);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  for (const [type, listener] of windowListeners.splice(0)) {
    window.removeEventListener(type, listener);
  }
  delete globals.ethereum;
  delete globals.okxwallet;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createDiscovery', () => {
  it('dispatches eip6963:requestProvider on start', () => {
    const request = vi.fn();
    listen('eip6963:requestProvider', request);
    const discovery = createDiscovery();

    expect(request).not.toHaveBeenCalled();

    discovery.start();

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('lists a wallet that answers the request synchronously', () => {
    const wallet = metamask();
    answerRequests(wallet);

    const listener = subscribe(startedDiscovery());

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith([announced(wallet)]);
  });

  it('lists valid announcements in arrival order', () => {
    const first = rabby();
    const second = metamask();
    const listener = subscribe(startedDiscovery());

    announce(first);
    announce({ rdns: 'com.invalid.wallet', name: 'Invalid', provider: fakeProvider(), uuid: 'x' });
    announce(second);

    expect(latest(listener)).toEqual([announced(first), announced(second)]);
  });

  describe('a later announcement for an announced rdns', () => {
    it('with a new uuid replaces the earlier one in its position and notifies', () => {
      const second = metamask();
      const listener = subscribe(startedDiscovery());
      announce(rabby());
      announce(second);
      const replacement = { ...rabby(), name: 'Rabby Wallet', uuid: NEW_UUID };

      announce(replacement);

      expect(listener).toHaveBeenCalledTimes(4);
      expect(latest(listener)).toEqual([announced(replacement), announced(second)]);
      expect(latest(listener)?.[0].provider).toBe(replacement.provider);
    });

    it.each([
      ['a different name', { name: 'Rabby Copy' }],
      ['a different provider', { provider: fakeProvider() }],
    ])('with the same uuid and %s is ignored', (_, change) => {
      const wallet = rabby();
      const listener = subscribe(startedDiscovery());
      announce(wallet);

      announce({ ...wallet, ...change });

      expect(listener).toHaveBeenCalledTimes(2);
      expect(latest(listener)).toEqual([announced(wallet)]);
      expect(latest(listener)?.[0].provider).toBe(wallet.provider);
    });
  });

  it('calls a new subscriber with an empty list, then once per change', () => {
    const first = rabby();
    const second = metamask();
    const discovery = createDiscovery();
    const listener = subscribe(discovery);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith([]);

    discovery.start();

    expect(listener).toHaveBeenCalledTimes(1);

    announce(first);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith([announced(first)]);

    vi.advanceTimersByTime(5000);
    announce(second);

    expect(listener).toHaveBeenCalledTimes(3);
    expect(listener).toHaveBeenLastCalledWith([announced(first), announced(second)]);
  });

  describe('window.okxwallet with an OKX window.ethereum', () => {
    it('lists one OKX wallet when both are the same object', () => {
      const okx = fakeProvider({ isOkxWallet: true });
      globals.okxwallet = okx;
      globals.ethereum = okx;

      const wallets = latest(subscribe(startedDiscovery()));

      expect(wallets?.map(wallet => wallet.id)).toEqual(['injected:okx']);
      expect(wallets?.[0].provider).toBe(okx);
    });

    it('lists one OKX wallet, from window.okxwallet, when they are different objects', () => {
      const okxwallet = fakeProvider();
      globals.okxwallet = okxwallet;
      globals.ethereum = fakeProvider({ isOkxWallet: true });

      const wallets = latest(subscribe(startedDiscovery()));

      expect(wallets?.map(wallet => wallet.id)).toEqual(['injected:okx']);
      expect(wallets?.[0].provider).toBe(okxwallet);
    });
  });

  describe('a provider object', () => {
    function exampleWallet(): Announcement {
      return {
        rdns: 'com.example.wallet',
        name: 'Example Wallet',
        provider: fakeProvider({ isRabby: true }),
      };
    }

    it('announced and also window.ethereum is listed only as the announced wallet', () => {
      const wallet = exampleWallet();
      globals.ethereum = wallet.provider;
      answerRequests(wallet);

      const listener = subscribe(startedDiscovery());
      vi.advanceTimersByTime(3000);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(latest(listener)).toEqual([announced(wallet)]);
    });

    it('in window.ethereum is replaced by its announcement after detection', () => {
      const wallet = exampleWallet();
      globals.ethereum = wallet.provider;
      const listener = subscribe(startedDiscovery());

      expect(latestIds(listener)).toEqual(['injected:rabby']);

      announce(wallet);

      expect(listener).toHaveBeenCalledTimes(2);
      expect(latest(listener)).toEqual([announced(wallet)]);
    });

    it('announced under two rdns values is listed once, under the first', () => {
      const wallet = exampleWallet();
      const listener = subscribe(startedDiscovery());

      announce(wallet);
      announce({ ...wallet, rdns: 'com.other.wallet', name: 'Other Wallet' });

      expect(latest(listener)).toEqual([announced(wallet)]);
    });
  });

  describe('an injected wallet whose rdns was announced', () => {
    it('is not listed when the announcement comes before detection', () => {
      const wallet = metamask();
      globals.ethereum = fakeProvider({ isMetaMask: true });
      answerRequests(wallet);

      const listener = subscribe(startedDiscovery());
      vi.advanceTimersByTime(3000);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(latest(listener)).toEqual([announced(wallet)]);
    });

    it('is removed when the announcement comes after detection', () => {
      const wallet = metamask();
      globals.ethereum = fakeProvider({ isMetaMask: true });
      const listener = subscribe(startedDiscovery());

      expect(latestIds(listener)).toEqual(['injected:metamask']);

      announce(wallet);

      expect(listener).toHaveBeenCalledTimes(2);
      expect(latest(listener)).toEqual([announced(wallet)]);
    });

    it('stays unlisted when its announced provider is replaced by a new uuid', () => {
      const wallet = { ...metamask(), provider: fakeProvider({ isMetaMask: true }) };
      globals.ethereum = wallet.provider;
      answerRequests(wallet);
      const listener = subscribe(startedDiscovery());
      const replacement = { ...metamask(), uuid: NEW_UUID };

      announce(replacement);
      vi.advanceTimersByTime(3000);

      expect(listener).toHaveBeenCalledTimes(2);
      expect(latest(listener)).toEqual([announced(replacement)]);
    });
  });

  describe('late injection', () => {
    it('finds window.ethereum set during the polling window at the next poll', () => {
      const listener = subscribe(startedDiscovery());
      vi.advanceTimersByTime(1000);
      globals.ethereum = fakeProvider({ isMetaMask: true });

      expect(listener).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(200);

      expect(listener).toHaveBeenCalledTimes(2);
      expect(latestIds(listener)).toEqual(['injected:metamask']);
    });

    it('finds window.ethereum set after polling stops only on ethereum#initialized', () => {
      const listener = subscribe(startedDiscovery());
      vi.advanceTimersByTime(3500);

      expect(vi.getTimerCount()).toBe(0);

      globals.ethereum = fakeProvider({ isMetaMask: true });
      vi.advanceTimersByTime(1500);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(latest(listener)).toEqual([]);

      window.dispatchEvent(new Event('ethereum#initialized'));

      expect(listener).toHaveBeenCalledTimes(2);
      expect(latestIds(listener)).toEqual(['injected:metamask']);
    });
  });

  it('removes a wallet whose window.ethereum is deleted during polling', () => {
    globals.ethereum = fakeProvider({ isMetaMask: true });
    const listener = subscribe(startedDiscovery());

    expect(latestIds(listener)).toEqual(['injected:metamask']);

    vi.advanceTimersByTime(1000);
    delete globals.ethereum;
    vi.advanceTimersByTime(200);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(latest(listener)).toEqual([]);
  });

  it('notifies when window.ethereum is replaced by another provider of the same wallet', () => {
    globals.ethereum = fakeProvider({ isMetaMask: true });
    const listener = subscribe(startedDiscovery());
    const replacement = fakeProvider({ isMetaMask: true });

    vi.advanceTimersByTime(1000);
    globals.ethereum = replacement;
    vi.advanceTimersByTime(200);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(latestIds(listener)).toEqual(['injected:metamask']);
    expect(latest(listener)?.[0].provider).toBe(replacement);
  });

  it('does not notify again for a repeated announcement or unchanged polls', () => {
    const wallet = rabby();
    globals.ethereum = fakeProvider({ isMetaMask: true });
    const listener = subscribe(startedDiscovery());
    announce(wallet);

    expect(listener).toHaveBeenCalledTimes(2);

    announce(wallet);
    vi.advanceTimersByTime(3000);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(latestIds(listener)).toEqual(['eip6963:io.rabby', 'injected:metamask']);
  });

  it('notifies every subscriber', () => {
    const wallet = rabby();
    const discovery = startedDiscovery();
    const first = subscribe(discovery);
    const second = subscribe(discovery);

    announce(wallet);

    for (const listener of [first, second]) {
      expect(listener).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenLastCalledWith([announced(wallet)]);
    }
  });
});
