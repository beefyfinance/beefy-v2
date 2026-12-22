// @vitest-environment happy-dom

import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAutoConnect } from './auto-connect-storage.ts';
import type { AutoConnect } from './connection-types.ts';

const KEY = 'beefy.wallet.autoConnect';

const ENVIRONMENT: AutoConnect = { mode: 'environment' };
const SAVED_WALLET: AutoConnect = { mode: 'wallet', walletId: 'eip6963:io.metamask' };
const OFF: AutoConnect = { mode: 'off' };

let localStorageGetter: MockInstance<() => Storage>;

async function loadAutoConnectStorage() {
  vi.resetModules();
  return import('./auto-connect-storage.ts');
}

beforeEach(() => {
  localStorageGetter = vi.spyOn(window, 'localStorage', 'get').mockReturnValue(new Storage());
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseAutoConnect', () => {
  it.each([ENVIRONMENT, SAVED_WALLET, OFF])('accepts $mode', value => {
    expect(parseAutoConnect(JSON.stringify(value))).toStrictEqual(value);
  });

  it.each([
    { description: 'a missing value', raw: null },
    { description: 'an empty string', raw: '' },
    { description: 'malformed JSON', raw: '{"mode":' },
    { description: 'text that is not JSON', raw: 'off' },
    { description: 'null', raw: 'null' },
    { description: 'an empty array', raw: '[]' },
    { description: 'an array holding a valid value', raw: '[{"mode":"off"}]' },
    { description: 'a string', raw: '"off"' },
    { description: 'a number', raw: '1' },
    { description: 'a boolean', raw: 'true' },
    { description: 'an object without a mode', raw: '{}' },
    { description: 'an unknown mode', raw: '{"mode":"auto"}' },
    { description: 'a mode with different casing', raw: '{"mode":"Off"}' },
    { description: 'a non-string mode', raw: '{"mode":1}' },
    { description: 'a valid value nested under __proto__', raw: '{"__proto__":{"mode":"off"}}' },
    { description: 'wallet without a walletId', raw: '{"mode":"wallet"}' },
    { description: 'wallet with an empty walletId', raw: '{"mode":"wallet","walletId":""}' },
    { description: 'wallet with a numeric walletId', raw: '{"mode":"wallet","walletId":1}' },
    { description: 'wallet with a null walletId', raw: '{"mode":"wallet","walletId":null}' },
    {
      description: 'wallet with an array walletId',
      raw: '{"mode":"wallet","walletId":["eip6963:io.metamask"]}',
    },
  ])('gives environment for $description', ({ raw }) => {
    expect(parseAutoConnect(raw)).toStrictEqual(ENVIRONMENT);
  });

  it.each([
    { raw: '{"mode":"environment","walletId":"eip6963:io.metamask"}', expected: ENVIRONMENT },
    {
      raw: '{"mode":"wallet","walletId":"eip6963:io.metamask","address":"0x1"}',
      expected: SAVED_WALLET,
    },
    { raw: '{"mode":"off","walletId":"eip6963:io.metamask"}', expected: OFF },
  ])('drops extra keys from $expected.mode', ({ raw, expected }) => {
    expect(parseAutoConnect(raw)).toStrictEqual(expected);
  });
});

describe('writeAutoConnect and readAutoConnect', () => {
  it.each([ENVIRONMENT, SAVED_WALLET, OFF])(
    'round-trips $mode through beefy.wallet.autoConnect',
    async value => {
      const { AUTO_CONNECT_STORAGE_KEY, readAutoConnect, writeAutoConnect } =
        await loadAutoConnectStorage();

      writeAutoConnect(value);

      expect(AUTO_CONNECT_STORAGE_KEY).toBe(KEY);
      expect(localStorage.getItem(KEY)).toBe(JSON.stringify(value));
      expect(readAutoConnect()).toStrictEqual(value);
    }
  );

  it('reads a value stored by another tab', async () => {
    localStorage.setItem(KEY, JSON.stringify(OFF));
    const { readAutoConnect } = await loadAutoConnectStorage();

    expect(readAutoConnect()).toStrictEqual(OFF);
  });

  it('reads environment when nothing is stored', async () => {
    const { readAutoConnect } = await loadAutoConnectStorage();

    expect(readAutoConnect()).toStrictEqual(ENVIRONMENT);
  });

  it('reads environment when the stored value is invalid', async () => {
    localStorage.setItem(KEY, '{"mode":"wallet"}');
    const { readAutoConnect } = await loadAutoConnectStorage();

    expect(readAutoConnect()).toStrictEqual(ENVIRONMENT);
  });

  describe('when reading window.localStorage throws', () => {
    beforeEach(() => {
      localStorageGetter.mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
    });

    it('reads environment without throwing', async () => {
      const { readAutoConnect } = await loadAutoConnectStorage();

      expect(() => readAutoConnect()).not.toThrow();
      expect(readAutoConnect()).toStrictEqual(ENVIRONMENT);
    });

    it('keeps a written value in memory without throwing', async () => {
      const { readAutoConnect, writeAutoConnect } = await loadAutoConnectStorage();

      expect(() => writeAutoConnect(SAVED_WALLET)).not.toThrow();
      expect(readAutoConnect()).toStrictEqual(SAVED_WALLET);
    });
  });
});
