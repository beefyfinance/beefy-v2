import { createStorage } from '@wagmi/core';
import type { IKeyValueStorage } from '@walletconnect/keyvaluestorage';
import { safeStorage } from '../../../../../helpers/storage.ts';
import { withTimeoutSignal } from '../../../utils/async-utils.ts';

const KEY_VALUE_STORAGE_TIMEOUT_MS = 3000;

let sharedKeyValueStorage: Promise<IKeyValueStorage> | undefined;

export function createWalletStorage(walletId: string) {
  return createStorage({ key: walletStorageKey(walletId), storage: safeStorage });
}

export function clearWalletStorage(walletId: string): void {
  const prefix = `${walletStorageKey(walletId)}.`;
  for (const key of safeStorage.keys()) {
    if (key.startsWith(prefix)) {
      safeStorage.removeItem(key);
    }
  }
}

export function walletKeyValueStorage(walletId: string): IKeyValueStorage {
  const prefix = `${walletId}|`;
  const own = (key: string) => key.startsWith(prefix);
  const unprefixed = (key: string) => key.slice(prefix.length);
  return {
    getKeys: () =>
      withSharedKeyValueStorage(async storage =>
        (await storage.getKeys()).filter(own).map(unprefixed)
      ),
    getEntries: <T>() =>
      withSharedKeyValueStorage(async storage =>
        (await storage.getEntries<T>())
          .filter(([key]) => own(key))
          .map(([key, value]): [string, T] => [unprefixed(key), value])
      ),
    getItem: <T>(key: string) =>
      withSharedKeyValueStorage(storage => storage.getItem<T>(prefix + key)),
    setItem: <T>(key: string, value: T) =>
      withSharedKeyValueStorage(storage => storage.setItem(prefix + key, value)),
    removeItem: (key: string) =>
      withSharedKeyValueStorage(storage => storage.removeItem(prefix + key)),
  };
}

export async function clearWalletKeyValueStorage(walletId: string): Promise<void> {
  const storage = walletKeyValueStorage(walletId);
  const keys = await storage.getKeys();
  await Promise.all(keys.map(key => storage.removeItem(key)));
}

function walletStorageKey(walletId: string) {
  return `wagmi.${walletId}`;
}

function withSharedKeyValueStorage<T>(call: (storage: IKeyValueStorage) => Promise<T>): Promise<T> {
  return withTimeoutSignal(KEY_VALUE_STORAGE_TIMEOUT_MS, () => loadKeyValueStorage().then(call));
}

function loadKeyValueStorage(): Promise<IKeyValueStorage> {
  sharedKeyValueStorage ??= import('@walletconnect/keyvaluestorage')
    .then(({ KeyValueStorage }) => new KeyValueStorage())
    .catch((error: unknown) => {
      sharedKeyValueStorage = undefined;
      throw error;
    });
  return sharedKeyValueStorage;
}
