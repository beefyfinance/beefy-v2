import {
  type GenericSchema,
  literal,
  nonEmpty,
  object,
  parseJson,
  pipe,
  safeParse,
  string,
  variant,
} from 'valibot';
import { safeStorage } from '../../../../helpers/storage.ts';
import type { AutoConnect } from './connection-types.ts';

export const AUTO_CONNECT_STORAGE_KEY = 'beefy.wallet.autoConnect';

const $autoConnect: GenericSchema<string, AutoConnect> = pipe(
  string(),
  parseJson(),
  variant('mode', [
    object({ mode: literal('environment') }),
    object({ mode: literal('wallet'), walletId: pipe(string(), nonEmpty()) }),
    object({ mode: literal('off') }),
  ])
);

export function parseAutoConnect(raw: string | null): AutoConnect {
  const result = safeParse($autoConnect, raw);
  return result.success ? result.output : { mode: 'environment' };
}

export function readAutoConnect(): AutoConnect {
  return parseAutoConnect(safeStorage.getItem(AUTO_CONNECT_STORAGE_KEY));
}

export function writeAutoConnect(value: AutoConnect): void {
  safeStorage.setItem(AUTO_CONNECT_STORAGE_KEY, JSON.stringify(value));
}
