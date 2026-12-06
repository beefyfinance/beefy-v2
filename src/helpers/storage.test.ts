// @vitest-environment happy-dom

import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type SafeStorage = Awaited<ReturnType<typeof loadSafeStorage>>;

const WARNING = '[storage] failed';

let localStorageGetter: MockInstance<() => Storage | undefined>;
let warn: MockInstance<typeof console.warn>;

async function loadSafeStorage() {
  vi.resetModules();
  const { safeStorage } = await import('./storage.ts');
  return safeStorage;
}

function throwing(error: unknown) {
  return () => {
    throw error;
  };
}

function quotaExceeded() {
  return new DOMException('quota exceeded', 'QuotaExceededError');
}

function sortedKeys(safeStorage: SafeStorage) {
  return [...safeStorage.keys()].sort();
}

beforeEach(() => {
  localStorageGetter = vi.spyOn(globalThis, 'localStorage', 'get').mockReturnValue(new Storage());
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('safeStorage', () => {
  describe('with a working localStorage', () => {
    it('reads items from localStorage', async () => {
      localStorage.setItem('a', '1');
      const safeStorage = await loadSafeStorage();

      expect(safeStorage.getItem('a')).toBe('1');
    });

    it('returns null for a missing key', async () => {
      const safeStorage = await loadSafeStorage();

      expect(safeStorage.getItem('missing')).toBeNull();
    });

    it('writes items to localStorage', async () => {
      const safeStorage = await loadSafeStorage();

      safeStorage.setItem('a', '1');

      expect(localStorage.getItem('a')).toBe('1');
    });

    it('removes items from localStorage', async () => {
      localStorage.setItem('a', '1');
      const safeStorage = await loadSafeStorage();

      safeStorage.removeItem('a');

      expect(localStorage.getItem('a')).toBeNull();
    });

    it('lists the keys in localStorage', async () => {
      localStorage.setItem('a', '1');
      localStorage.setItem('b', '2');
      const safeStorage = await loadSafeStorage();

      expect(sortedKeys(safeStorage)).toEqual(['a', 'b']);
    });
  });

  describe('when reading localStorage throws', () => {
    beforeEach(() => {
      localStorageGetter.mockImplementation(throwing(new DOMException('denied', 'SecurityError')));
    });

    it('never throws', async () => {
      const safeStorage = await loadSafeStorage();

      expect(() => safeStorage.getItem('a')).not.toThrow();
      expect(() => safeStorage.setItem('a', '1')).not.toThrow();
      expect(() => safeStorage.removeItem('a')).not.toThrow();
      expect(() => safeStorage.keys()).not.toThrow();
    });

    it('returns null from getItem', async () => {
      const safeStorage = await loadSafeStorage();

      expect(safeStorage.getItem('a')).toBeNull();
    });

    it('keeps written items in memory', async () => {
      const safeStorage = await loadSafeStorage();

      safeStorage.setItem('a', '1');

      expect(safeStorage.getItem('a')).toBe('1');
      expect(safeStorage.keys()).toEqual(['a']);
    });

    it('forgets items removed after being written', async () => {
      const safeStorage = await loadSafeStorage();
      safeStorage.setItem('a', '1');

      safeStorage.removeItem('a');

      expect(safeStorage.getItem('a')).toBeNull();
      expect(safeStorage.keys()).toEqual([]);
    });
  });

  describe('without a localStorage', () => {
    beforeEach(() => {
      localStorageGetter.mockReturnValue(undefined);
    });

    it('returns null for a key never written', async () => {
      const safeStorage = await loadSafeStorage();

      expect(safeStorage.getItem('a')).toBeNull();
      expect(safeStorage.keys()).toEqual([]);
    });

    it('keeps written items in memory', async () => {
      const safeStorage = await loadSafeStorage();

      safeStorage.setItem('a', '1');
      safeStorage.setItem('b', '2');
      safeStorage.removeItem('b');

      expect(safeStorage.getItem('a')).toBe('1');
      expect(safeStorage.getItem('b')).toBeNull();
      expect(safeStorage.keys()).toEqual(['a']);
    });

    it('logs nothing', async () => {
      const safeStorage = await loadSafeStorage();

      safeStorage.getItem('a');
      safeStorage.setItem('b', '1');
      safeStorage.removeItem('c');
      safeStorage.keys();

      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('when a localStorage method throws', () => {
    it('keeps a value that setItem could not store in memory, over the stored value', async () => {
      localStorage.setItem('a', 'old');
      vi.spyOn(localStorage, 'setItem').mockImplementation(throwing(quotaExceeded()));
      const safeStorage = await loadSafeStorage();

      expect(() => safeStorage.setItem('a', 'new')).not.toThrow();

      expect(safeStorage.getItem('a')).toBe('new');
      expect(localStorage.getItem('a')).toBe('old');
      expect(safeStorage.keys()).toEqual(['a']);
    });

    it('hides a key that removeItem could not remove', async () => {
      localStorage.setItem('a', '1');
      vi.spyOn(localStorage, 'removeItem').mockImplementation(throwing(new Error('blocked')));
      const safeStorage = await loadSafeStorage();

      expect(() => safeStorage.removeItem('a')).not.toThrow();

      expect(safeStorage.getItem('a')).toBeNull();
      expect(localStorage.getItem('a')).toBe('1');
      expect(safeStorage.keys()).toEqual([]);
    });

    it('returns null when getItem throws', async () => {
      localStorage.setItem('a', '1');
      vi.spyOn(localStorage, 'getItem').mockImplementation(throwing(new Error('blocked')));
      const safeStorage = await loadSafeStorage();

      expect(safeStorage.getItem('a')).toBeNull();
    });

    it('lists only the keys held in memory when listing localStorage throws', async () => {
      localStorage.setItem('stored', '1');
      vi.spyOn(localStorage, 'setItem').mockImplementation(throwing(quotaExceeded()));
      vi.spyOn(localStorage, 'key').mockImplementation(throwing(new Error('blocked')));
      const safeStorage = await loadSafeStorage();
      safeStorage.setItem('memory', '1');

      expect(safeStorage.keys()).toEqual(['memory']);
    });
  });

  describe('after a write kept in memory', () => {
    it('writes through to localStorage and stops shadowing it once setItem succeeds', async () => {
      vi.spyOn(localStorage, 'setItem').mockImplementationOnce(throwing(quotaExceeded()));
      const safeStorage = await loadSafeStorage();
      safeStorage.setItem('a', '1');

      safeStorage.setItem('a', '2');

      expect(localStorage.getItem('a')).toBe('2');
      localStorage.setItem('a', '3');
      expect(safeStorage.getItem('a')).toBe('3');
    });

    it('stops shadowing localStorage once removeItem succeeds', async () => {
      vi.spyOn(localStorage, 'setItem').mockImplementationOnce(throwing(quotaExceeded()));
      const safeStorage = await loadSafeStorage();
      safeStorage.setItem('a', '1');

      safeStorage.removeItem('a');

      expect(safeStorage.getItem('a')).toBeNull();
      localStorage.setItem('a', '3');
      expect(safeStorage.getItem('a')).toBe('3');
    });
  });

  describe('logging', () => {
    it('logs one warning per operation when reading localStorage throws', async () => {
      const denied = new DOMException('denied', 'SecurityError');
      localStorageGetter.mockImplementation(throwing(denied));
      const safeStorage = await loadSafeStorage();

      safeStorage.getItem('a');
      safeStorage.setItem('b', '1');
      safeStorage.removeItem('c');
      safeStorage.keys();

      expect(warn.mock.calls).toStrictEqual([
        [WARNING, { operation: 'getItem', key: 'a', error: denied }],
        [WARNING, { operation: 'setItem', key: 'b', error: denied }],
        [WARNING, { operation: 'removeItem', key: 'c', error: denied }],
        [WARNING, { operation: 'keys', error: denied }],
      ]);
    });

    it.each([
      {
        method: 'getItem',
        run: (safeStorage: SafeStorage) => safeStorage.getItem('a'),
        detail: { operation: 'getItem', key: 'a' },
      },
      {
        method: 'setItem',
        run: (safeStorage: SafeStorage) => safeStorage.setItem('a', '2'),
        detail: { operation: 'setItem', key: 'a' },
      },
      {
        method: 'removeItem',
        run: (safeStorage: SafeStorage) => safeStorage.removeItem('a'),
        detail: { operation: 'removeItem', key: 'a' },
      },
      {
        method: 'key',
        run: (safeStorage: SafeStorage) => safeStorage.keys(),
        detail: { operation: 'keys' },
      },
    ] as const)(
      'logs one warning when localStorage.$method throws',
      async ({ method, run, detail }) => {
        localStorage.setItem('a', '1');
        const error = new Error(`${method} failed`);
        vi.spyOn(localStorage, method).mockImplementation(throwing(error));
        const safeStorage = await loadSafeStorage();

        run(safeStorage);

        expect(warn.mock.calls).toStrictEqual([[WARNING, { ...detail, error }]]);
      }
    );

    it('logs nothing when every operation succeeds', async () => {
      localStorage.setItem('a', '1');
      const safeStorage = await loadSafeStorage();

      safeStorage.getItem('a');
      safeStorage.setItem('b', '2');
      safeStorage.removeItem('a');
      safeStorage.keys();

      expect(warn).not.toHaveBeenCalled();
    });
  });
});
