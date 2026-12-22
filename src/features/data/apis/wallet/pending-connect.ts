import { nonEmpty, number, object, parseJson, pipe, safeParse, string } from 'valibot';
import { safeStorage } from '../../../../helpers/storage.ts';

export const PENDING_CONNECT_STORAGE_KEY = 'beefy.wallet.pendingConnect';
export const PENDING_CONNECT_TTL_MS = 5 * 60 * 1000;

const $pendingConnect = pipe(
  string(),
  parseJson(),
  object({ walletId: pipe(string(), nonEmpty()), expiresAt: number() })
);

export function writePendingConnect(walletId: string, now: number = Date.now()): void {
  safeStorage.setItem(
    PENDING_CONNECT_STORAGE_KEY,
    JSON.stringify({ walletId, expiresAt: now + PENDING_CONNECT_TTL_MS })
  );
}

export function readPendingConnect(now: number = Date.now()): { walletId: string } | undefined {
  const result = safeParse($pendingConnect, safeStorage.getItem(PENDING_CONNECT_STORAGE_KEY));
  if (!result.success || result.output.expiresAt <= now) {
    return undefined;
  }
  return { walletId: result.output.walletId };
}

export function removePendingConnect(): void {
  safeStorage.removeItem(PENDING_CONNECT_STORAGE_KEY);
}
