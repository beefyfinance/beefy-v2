// @vitest-environment happy-dom

import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'beefy.wallet.pendingConnect';
const TTL = 5 * 60 * 1000;
const NOW = 1_700_000_000_000;
const WALLET_ID = 'wc:metamask';

let localStorageGetter: MockInstance<() => Storage>;

async function loadPendingConnect() {
  vi.resetModules();
  return import('./pending-connect.ts');
}

function stored(): unknown {
  const raw = localStorage.getItem(KEY);
  return raw === null ? null : JSON.parse(raw);
}

beforeEach(() => {
  localStorageGetter = vi.spyOn(window, 'localStorage', 'get').mockReturnValue(new Storage());
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('writePendingConnect and readPendingConnect', () => {
  it('uses beefy.wallet.pendingConnect and a five minute lifetime', async () => {
    const { PENDING_CONNECT_STORAGE_KEY, PENDING_CONNECT_TTL_MS } = await loadPendingConnect();

    expect(PENDING_CONNECT_STORAGE_KEY).toBe(KEY);
    expect(PENDING_CONNECT_TTL_MS).toBe(TTL);
  });

  it('stores the wallet id with an expiry five minutes ahead', async () => {
    const { writePendingConnect } = await loadPendingConnect();

    writePendingConnect(WALLET_ID, NOW);

    expect(stored()).toStrictEqual({ walletId: WALLET_ID, expiresAt: NOW + TTL });
  });

  it('reads the wallet id back until it expires', async () => {
    const { readPendingConnect, writePendingConnect } = await loadPendingConnect();

    writePendingConnect(WALLET_ID, NOW);

    expect(readPendingConnect(NOW)).toStrictEqual({ walletId: WALLET_ID });
    expect(readPendingConnect(NOW + TTL - 1)).toStrictEqual({ walletId: WALLET_ID });
    expect(readPendingConnect(NOW + TTL)).toBeUndefined();
    expect(readPendingConnect(NOW + TTL + 1)).toBeUndefined();
  });

  it('reads a value stored before the page loaded', async () => {
    localStorage.setItem(KEY, JSON.stringify({ walletId: WALLET_ID, expiresAt: NOW + 1 }));
    const { readPendingConnect } = await loadPendingConnect();

    expect(readPendingConnect(NOW)).toStrictEqual({ walletId: WALLET_ID });
    expect(readPendingConnect(NOW + 1)).toBeUndefined();
  });

  it('uses the current time when none is given', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(NOW);
    const { readPendingConnect, writePendingConnect } = await loadPendingConnect();

    writePendingConnect(WALLET_ID);

    expect(stored()).toStrictEqual({ walletId: WALLET_ID, expiresAt: NOW + TTL });
    expect(readPendingConnect()).toStrictEqual({ walletId: WALLET_ID });

    now.mockReturnValue(NOW + TTL);

    expect(readPendingConnect()).toBeUndefined();
  });

  it.each([
    { description: 'nothing is stored', raw: null },
    { description: 'malformed JSON', raw: '{"walletId":' },
    { description: 'null', raw: 'null' },
    {
      description: 'an array holding a valid value',
      raw: JSON.stringify([{ walletId: WALLET_ID, expiresAt: NOW + TTL }]),
    },
    { description: 'a string', raw: JSON.stringify(WALLET_ID) },
    { description: 'a missing walletId', raw: JSON.stringify({ expiresAt: NOW + TTL }) },
    {
      description: 'an empty walletId',
      raw: JSON.stringify({ walletId: '', expiresAt: NOW + TTL }),
    },
    {
      description: 'a numeric walletId',
      raw: JSON.stringify({ walletId: 1, expiresAt: NOW + TTL }),
    },
    { description: 'a missing expiresAt', raw: JSON.stringify({ walletId: WALLET_ID }) },
    {
      description: 'a string expiresAt',
      raw: JSON.stringify({ walletId: WALLET_ID, expiresAt: String(NOW + TTL) }),
    },
    {
      description: 'a null expiresAt',
      raw: JSON.stringify({ walletId: WALLET_ID, expiresAt: null }),
    },
  ])('reads nothing for $description', async ({ raw }) => {
    if (raw !== null) {
      localStorage.setItem(KEY, raw);
    }
    const { readPendingConnect } = await loadPendingConnect();

    expect(readPendingConnect(NOW)).toBeUndefined();
  });
});

describe('removePendingConnect', () => {
  it('removes the stored value', async () => {
    const { readPendingConnect, removePendingConnect, writePendingConnect } =
      await loadPendingConnect();
    writePendingConnect(WALLET_ID, NOW);
    expect(localStorage.getItem(KEY)).not.toBeNull();

    removePendingConnect();

    expect(localStorage.getItem(KEY)).toBeNull();
    expect(readPendingConnect(NOW)).toBeUndefined();
  });
});

describe('when reading window.localStorage throws', () => {
  beforeEach(() => {
    localStorageGetter.mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
  });

  it('writes, reads and removes without throwing', async () => {
    const { readPendingConnect, removePendingConnect, writePendingConnect } =
      await loadPendingConnect();

    expect(() => writePendingConnect(WALLET_ID, NOW)).not.toThrow();
    expect(() => readPendingConnect(NOW)).not.toThrow();
    expect(() => removePendingConnect()).not.toThrow();
  });

  it('keeps the marker in memory', async () => {
    const { readPendingConnect, removePendingConnect, writePendingConnect } =
      await loadPendingConnect();

    writePendingConnect(WALLET_ID, NOW);

    expect(readPendingConnect(NOW)).toStrictEqual({ walletId: WALLET_ID });

    removePendingConnect();

    expect(readPendingConnect(NOW)).toBeUndefined();
  });
});
