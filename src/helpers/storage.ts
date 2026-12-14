type Operation = 'getItem' | 'setItem' | 'removeItem' | 'keys';

const overlay = new Map<string, string | null>();

export const safeStorage = {
  getItem(key: string): string | null {
    if (overlay.has(key)) {
      return overlay.get(key) ?? null;
    }
    return guarded('getItem', key, storage => storage.getItem(key), null);
  },
  setItem(key: string, value: string): void {
    write('setItem', key, value, storage => storage.setItem(key, value));
  },
  removeItem(key: string): void {
    write('removeItem', key, null, storage => storage.removeItem(key));
  },
  keys(): string[] {
    const keys = new Set(guarded('keys', undefined, storedKeys, []));
    for (const [key, value] of overlay) {
      if (value === null) {
        keys.delete(key);
      } else {
        keys.add(key);
      }
    }
    return [...keys];
  },
};

function guarded<T>(
  operation: Operation,
  key: string | undefined,
  run: (storage: Storage) => T,
  fallback: T
): T {
  try {
    // absent outside browsers
    const storage = globalThis.localStorage as Storage | undefined;
    return storage ? run(storage) : fallback;
  } catch (error) {
    console.warn(
      '[storage] failed',
      key === undefined ? { operation, error } : { operation, key, error }
    );
    return fallback;
  }
}

function write(
  operation: Operation,
  key: string,
  overlayValue: string | null,
  run: (storage: Storage) => void
) {
  const written = guarded(
    operation,
    key,
    storage => {
      run(storage);
      return true;
    },
    false
  );
  if (written) {
    overlay.delete(key);
  } else {
    overlay.set(key, overlayValue);
  }
}

function storedKeys(storage: Storage): string[] {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
    (key): key is string => key !== null
  );
}
