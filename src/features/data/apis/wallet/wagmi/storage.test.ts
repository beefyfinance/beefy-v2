// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import type * as KeyValueStorageModule from '@walletconnect/keyvaluestorage';
import type { IKeyValueStorage } from '@walletconnect/keyvaluestorage';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const kv = { imported: vi.fn(), constructed: vi.fn() };

const UNIVERSAL_PROVIDER_PREFIX = 'wc@2:universal_provider:';
const LEGACY_WALLETCONNECT_KEY = 'wc@2:core:0.3//keychain';

const STORE_CALLS = {
  getKeys: storage => storage.getKeys(),
  getEntries: storage => storage.getEntries(),
  getItem: storage => storage.getItem('one'),
  setItem: storage => storage.setItem('one', 1),
  removeItem: storage => storage.removeItem('one'),
} satisfies Record<keyof IKeyValueStorage, (storage: IKeyValueStorage) => Promise<unknown>>;

async function loadStorage() {
  vi.resetModules();
  vi.doMock('@walletconnect/keyvaluestorage', async importOriginal => {
    kv.imported();
    const actual = await importOriginal<typeof KeyValueStorageModule>();
    class KeyValueStorage extends actual.KeyValueStorage {
      constructor() {
        super();
        kv.constructed();
      }
    }
    return { ...actual, KeyValueStorage, default: KeyValueStorage };
  });
  return import('./storage.ts');
}

function localStorageKeys() {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).sort();
}

async function sortedKeys(storage: IKeyValueStorage) {
  return (await storage.getKeys()).sort();
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe('createWalletStorage', () => {
  it("stores an injected wallet's disconnect shim under wagmi.<walletId>.<connector key>", async () => {
    const { createWalletStorage } = await loadStorage();

    await createWalletStorage('eip6963:io.metamask').setItem(
      'eip6963:io.metamask.disconnected',
      true
    );

    expect(localStorageKeys()).toEqual([
      'wagmi.eip6963:io.metamask.eip6963:io.metamask.disconnected',
    ]);
    expect(localStorage.getItem('wagmi.eip6963:io.metamask.eip6963:io.metamask.disconnected')).toBe(
      'true'
    );
  });

  it("stores a WalletConnect wallet's requested chains under wagmi.<walletId>.<connector key>", async () => {
    const { createWalletStorage } = await loadStorage();

    await createWalletStorage('wc:metamask').setItem('wc:metamask.requestedChains', [1]);

    expect(localStorageKeys()).toEqual(['wagmi.wc:metamask.wc:metamask.requestedChains']);
    expect(localStorage.getItem('wagmi.wc:metamask.wc:metamask.requestedChains')).toBe('[1]');
  });

  it('never shares a localStorage key between two wallets writing the same connector key', async () => {
    const { createWalletStorage } = await loadStorage();
    const first = createWalletStorage('wc:first');
    const second = createWalletStorage('wc:second');

    await first.setItem('walletConnect.requestedChains', [1]);
    await second.setItem('walletConnect.requestedChains', [10]);

    expect(localStorageKeys()).toEqual([
      'wagmi.wc:first.walletConnect.requestedChains',
      'wagmi.wc:second.walletConnect.requestedChains',
    ]);
    expect(await first.getItem('walletConnect.requestedChains')).toEqual([1]);
    expect(await second.getItem('walletConnect.requestedChains')).toEqual([10]);
  });

  it('reads back what it wrote, and nothing after removing it', async () => {
    const { createWalletStorage } = await loadStorage();
    const storage = createWalletStorage('wc:metamask');

    await storage.setItem('wc:metamask.requestedChains', [1, 56]);
    expect(await storage.getItem('wc:metamask.requestedChains')).toEqual([1, 56]);

    await storage.removeItem('wc:metamask.requestedChains');
    expect(await storage.getItem('wc:metamask.requestedChains')).toBeNull();
  });

  it("keeps WalletConnect wallets' keys out of the key-value storage's localStorage migration", async () => {
    localStorage.setItem(LEGACY_WALLETCONNECT_KEY, '{}');
    const { createWalletStorage, walletKeyValueStorage } = await loadStorage();
    await createWalletStorage('wc:metamask').setItem('wc:metamask.requestedChains', [1]);
    await createWalletStorage('wc:generic').setItem('wc:generic.requestedChains', [1]);
    await createWalletStorage('eip6963:io.metamask').setItem(
      'eip6963:io.metamask.disconnected',
      true
    );

    await walletKeyValueStorage('wc:metamask').getKeys();

    expect(localStorageKeys()).toEqual([
      'wagmi.eip6963:io.metamask.eip6963:io.metamask.disconnected',
      'wagmi.wc:generic.wc:generic.requestedChains',
      'wagmi.wc:metamask.wc:metamask.requestedChains',
    ]);
  });
});

describe('clearWalletStorage', () => {
  it("removes only that wallet's keys", async () => {
    localStorage.setItem('wagmi.wc:x.wc:x.requestedChains', '[1]');
    localStorage.setItem('wagmi.wc:x.wc:x.other', '1');
    localStorage.setItem('wagmi.wc:xy.wc:xy.requestedChains', '[1]');
    localStorage.setItem('wagmi.wc:x', '1');
    localStorage.setItem('autoConnect', '{}');
    const { clearWalletStorage } = await loadStorage();

    clearWalletStorage('wc:x');

    expect(localStorageKeys()).toEqual([
      'autoConnect',
      'wagmi.wc:x',
      'wagmi.wc:xy.wc:xy.requestedChains',
    ]);
  });
});

describe('walletKeyValueStorage', () => {
  it('creates the shared store on first use only, once for all wallets', async () => {
    const { walletKeyValueStorage } = await loadStorage();
    const first = walletKeyValueStorage('wc:first');
    const second = walletKeyValueStorage('wc:second');

    expect(kv.imported).not.toHaveBeenCalled();
    expect(kv.constructed).not.toHaveBeenCalled();

    await Promise.all([first.getItem('one'), second.getItem('one')]);
    await first.setItem('one', 1);
    await second.getKeys();

    expect(kv.imported).toHaveBeenCalledTimes(1);
    expect(kv.constructed).toHaveBeenCalledTimes(1);
  });

  it('creates the shared store again on the next call after creating it failed', async () => {
    kv.constructed.mockImplementationOnce(() => {
      throw new Error('construct failed');
    });
    const { walletKeyValueStorage } = await loadStorage();
    const storage = walletKeyValueStorage('wc:first');

    await expect(storage.getKeys()).rejects.toThrow('construct failed');
    await storage.setItem('one', 1);

    expect(await storage.getItem('one')).toBe(1);
    expect(kv.constructed).toHaveBeenCalledTimes(2);
  });

  it('reads back what it wrote, and nothing after removing it', async () => {
    const { walletKeyValueStorage } = await loadStorage();
    const storage = walletKeyValueStorage('wc:first');

    await storage.setItem('one', { value: 1 });
    expect(await storage.getItem('one')).toEqual({ value: 1 });

    await storage.removeItem('one');
    expect(await storage.getItem('one')).toBeUndefined();
  });

  it("keeps two wallets' items apart under the same key", async () => {
    const { walletKeyValueStorage } = await loadStorage();
    const first = walletKeyValueStorage('wc:first');
    const second = walletKeyValueStorage('wc:second');

    await first.setItem('one', 'first');
    await second.setItem('one', 'second');
    expect(await first.getItem('one')).toBe('first');
    expect(await second.getItem('one')).toBe('second');

    await first.removeItem('one');
    expect(await first.getItem('one')).toBeUndefined();
    expect(await second.getItem('one')).toBe('second');
  });

  it("lists only the wallet's own keys, without the prefix", async () => {
    localStorage.setItem(LEGACY_WALLETCONNECT_KEY, '{}');
    const { walletKeyValueStorage } = await loadStorage();
    const x = walletKeyValueStorage('wc:x');
    const xy = walletKeyValueStorage('wc:xy');

    await x.setItem('one', 1);
    await x.setItem('two', 2);
    await xy.setItem('one', 10);
    await xy.setItem('three', 30);

    expect(await sortedKeys(x)).toEqual(['one', 'two']);
    expect(await sortedKeys(xy)).toEqual(['one', 'three']);
  });

  it("lists none of the keys of a wallet whose id extends the wallet's id after a colon", async () => {
    const { walletKeyValueStorage } = await loadStorage();
    const x = walletKeyValueStorage('wc:x');
    const xy = walletKeyValueStorage('wc:x:y');

    await x.setItem('one', 1);
    await xy.setItem('two', 2);

    expect(await sortedKeys(x)).toEqual(['one']);
    expect(await sortedKeys(xy)).toEqual(['two']);
  });

  it("lists only the wallet's own entries, without the prefix", async () => {
    const { walletKeyValueStorage } = await loadStorage();
    const x = walletKeyValueStorage('wc:x');
    const xy = walletKeyValueStorage('wc:xy');

    await x.setItem('one', 1);
    await x.setItem('two', { value: 2 });
    await xy.setItem('one', 10);

    expect((await x.getEntries()).sort(([a], [b]) => a.localeCompare(b))).toEqual([
      ['one', 1],
      ['two', { value: 2 }],
    ]);
    expect(await xy.getEntries()).toEqual([['one', 10]]);
  });

  it(`keeps another wallet's ${UNIVERSAL_PROVIDER_PREFIX} keys when one wallet removes all of its own`, async () => {
    const { walletKeyValueStorage } = await loadStorage();
    const first = walletKeyValueStorage('wc:first');
    const second = walletKeyValueStorage('wc:second');
    const namespaces = `${UNIVERSAL_PROVIDER_PREFIX}/namespaces`;
    const optionalNamespaces = `${UNIVERSAL_PROVIDER_PREFIX}/optionalNamespaces`;
    const session = 'wc@2:client:0.3:wc:first//session';
    for (const storage of [first, second]) {
      await storage.setItem(namespaces, { eip155: {} });
      await storage.setItem(optionalNamespaces, { eip155: {} });
    }
    await first.setItem(session, []);

    const firstKeys = await first.getKeys();
    for (const key of firstKeys.filter(key => key.startsWith(UNIVERSAL_PROVIDER_PREFIX))) {
      await first.removeItem(key);
    }

    expect(firstKeys.filter(key => key.startsWith(UNIVERSAL_PROVIDER_PREFIX))).toHaveLength(2);
    expect(await first.getItem(namespaces)).toBeUndefined();
    expect(await first.getItem(optionalNamespaces)).toBeUndefined();
    expect(await first.getItem(session)).toEqual([]);
    expect(await second.getItem(namespaces)).toEqual({ eip155: {} });
    expect(await second.getItem(optionalNamespaces)).toEqual({ eip155: {} });
  });

  it.each(Object.keys(STORE_CALLS) as (keyof typeof STORE_CALLS)[])(
    'rejects %s after 3 s when the store does not answer',
    async method => {
      const { walletKeyValueStorage } = await loadStorage();
      const storage = walletKeyValueStorage('wc:first');
      await storage.getKeys();
      const { KeyValueStorage } = await import('@walletconnect/keyvaluestorage');
      vi.spyOn(KeyValueStorage.prototype, method).mockImplementation(() => new Promise(() => {}));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const resolved = vi.fn();
      const rejected = vi.fn();

      STORE_CALLS[method](storage).then(resolved, rejected);
      await vi.advanceTimersByTimeAsync(2999);
      expect(rejected).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      expect(resolved).not.toHaveBeenCalled();
      expect(rejected).toHaveBeenCalledWith(expect.any(Error));
    }
  );
});

describe('clearWalletKeyValueStorage', () => {
  it("removes only that wallet's keys", async () => {
    const { clearWalletKeyValueStorage, walletKeyValueStorage } = await loadStorage();
    const x = walletKeyValueStorage('wc:x');
    const xy = walletKeyValueStorage('wc:xy');
    await x.setItem('one', 1);
    await x.setItem(`${UNIVERSAL_PROVIDER_PREFIX}/namespaces`, {});
    await xy.setItem('one', 10);
    await xy.setItem('two', 20);

    await clearWalletKeyValueStorage('wc:x');

    expect(await x.getKeys()).toEqual([]);
    expect(await sortedKeys(xy)).toEqual(['one', 'two']);
    expect(await xy.getItem('one')).toBe(10);
  });
});
