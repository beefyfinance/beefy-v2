import type { Address } from 'viem';
import { describe, expect, it } from 'vitest';
import type { AutoConnect, ReconnectStatus, WalletConnectionSummary } from './connection-types.ts';
import type { ActiveConnection, AutoConnectEvent } from './policy.ts';
import { isEligible, nextAutoConnect, selectActive } from './policy.ts';
import type { WalletOption } from './registry-types.ts';

type PolicyState = Parameters<typeof nextAutoConnect>[0];

const ALICE: Address = '0xaaaa00000000000000000000000000000000000a';
const BOB: Address = '0xbbbb00000000000000000000000000000000000b';
const CAROL: Address = '0xcccc00000000000000000000000000000000000c';

const METAMASK = 'eip6963:io.metamask';
const RABBY = 'eip6963:io.rabby';
const WALLETCONNECT = 'wc:walletconnect';
const COINBASE = 'coinbase';
const UNLISTED_FIRST = 'eip6963:com.unlisted.first';
const UNLISTED_SECOND = 'eip6963:com.unlisted.second';

const OPTIONS: readonly WalletOption[] = [METAMASK, RABBY, WALLETCONNECT, COINBASE].map(id => ({
  id,
  name: id,
  icon: `${id}.svg`,
  connect: 'external',
  installed: true,
  providedByEnvironment: id.startsWith('eip6963:'),
}));

const ENVIRONMENT: AutoConnect = { mode: 'environment' };
const OFF: AutoConnect = { mode: 'off' };

const IDLE: ReconnectStatus = { status: 'idle' };
const PENDING: ReconnectStatus = { status: 'pending' };

const CONNECT_SUCCEEDED: AutoConnectEvent = { type: 'connect-succeeded', walletId: METAMASK };
const DISCONNECTED: AutoConnectEvent = { type: 'disconnected' };
const RECOMPUTED: AutoConnectEvent = { type: 'recomputed' };

function saved(walletId: string): AutoConnect {
  return { mode: 'wallet', walletId };
}

function environmentConnection(
  walletId: string,
  overrides: Partial<WalletConnectionSummary> = {}
): WalletConnectionSummary {
  return {
    walletId,
    accounts: [ALICE],
    networkChainId: 1,
    chainId: 'ethereum',
    providedByEnvironment: true,
    ...overrides,
  };
}

function staticConnection(
  walletId: string,
  overrides: Partial<WalletConnectionSummary> = {}
): WalletConnectionSummary {
  return environmentConnection(walletId, { providedByEnvironment: false, ...overrides });
}

function active(
  walletId: string,
  address: Address,
  overrides: Partial<ActiveConnection> = {}
): ActiveConnection {
  return { walletId, address, networkChainId: 1, chainId: 'ethereum', ...overrides };
}

function policyState(
  autoConnect: AutoConnect,
  overrides: Partial<Omit<PolicyState, 'autoConnect'>> = {}
): PolicyState {
  return { autoConnect, reconnect: IDLE, active: null, ...overrides };
}

function fallbackFrom(from: AutoConnect): AutoConnectEvent {
  return { type: 'reconnect-fallback', from };
}

function upperHex(address: Address): string {
  return `0x${address.slice(2).toUpperCase()}`;
}

describe('isEligible', () => {
  it('allows only wallets provided by the environment in environment mode', () => {
    expect(isEligible(environmentConnection(METAMASK), ENVIRONMENT)).toBe(true);
    expect(isEligible(staticConnection(WALLETCONNECT), ENVIRONMENT)).toBe(false);
  });

  it('allows only the saved static wallet in wallet mode', () => {
    const autoConnect = saved(WALLETCONNECT);

    expect(isEligible(staticConnection(WALLETCONNECT), autoConnect)).toBe(true);
    expect(isEligible(staticConnection(COINBASE), autoConnect)).toBe(false);
    expect(isEligible(environmentConnection(METAMASK), autoConnect)).toBe(false);
  });

  it('allows only the saved environment wallet in wallet mode', () => {
    const autoConnect = saved(METAMASK);

    expect(isEligible(environmentConnection(METAMASK), autoConnect)).toBe(true);
    expect(isEligible(environmentConnection(RABBY), autoConnect)).toBe(false);
  });

  it('allows nothing in off mode', () => {
    expect(isEligible(environmentConnection(METAMASK), OFF)).toBe(false);
    expect(isEligible(staticConnection(WALLETCONNECT), OFF)).toBe(false);
  });
});

describe('selectActive', () => {
  it('prefers the connection whose first account is the persisted address over option order', () => {
    const connections = [
      environmentConnection(METAMASK, { accounts: [ALICE] }),
      environmentConnection(RABBY, { accounts: [BOB], networkChainId: 137, chainId: 'polygon' }),
    ];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, BOB, IDLE)).toStrictEqual(
      active(RABBY, BOB, { networkChainId: 137, chainId: 'polygon' })
    );
  });

  it('matches the persisted address case-insensitively and keeps the account as connected', () => {
    const connections = [
      environmentConnection(METAMASK, { accounts: [ALICE] }),
      environmentConnection(RABBY, { accounts: [BOB] }),
    ];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, upperHex(BOB), IDLE)).toStrictEqual(
      active(RABBY, BOB)
    );
  });

  it('matches the persisted address only against the first account', () => {
    const connections = [
      environmentConnection(METAMASK, { accounts: [ALICE] }),
      environmentConnection(RABBY, { accounts: [CAROL, BOB] }),
    ];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, BOB, IDLE)).toStrictEqual(
      active(METAMASK, ALICE)
    );
  });

  it('prefers the persisted address match over a wallet that is in the options', () => {
    const connections = [
      environmentConnection(METAMASK, { accounts: [ALICE] }),
      environmentConnection(UNLISTED_FIRST, { accounts: [BOB] }),
    ];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, BOB, IDLE)).toStrictEqual(
      active(UNLISTED_FIRST, BOB)
    );
  });

  it('follows option order when no connection matches the persisted address', () => {
    const connections = [
      environmentConnection(RABBY, { accounts: [BOB] }),
      environmentConnection(METAMASK, { accounts: [ALICE] }),
    ];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, CAROL, IDLE)).toStrictEqual(
      active(METAMASK, ALICE)
    );
    expect(selectActive(connections, ENVIRONMENT, OPTIONS, undefined, IDLE)).toStrictEqual(
      active(METAMASK, ALICE)
    );
  });

  it('puts connections whose wallet is not in the options last, in their given order', () => {
    const first = environmentConnection(UNLISTED_FIRST, { accounts: [ALICE] });
    const second = environmentConnection(UNLISTED_SECOND, { accounts: [BOB] });
    const listed = environmentConnection(RABBY, { accounts: [CAROL] });

    expect(
      selectActive([first, second, listed], ENVIRONMENT, OPTIONS, undefined, IDLE)
    ).toStrictEqual(active(RABBY, CAROL));
    expect(selectActive([first, second], ENVIRONMENT, OPTIONS, undefined, IDLE)).toStrictEqual(
      active(UNLISTED_FIRST, ALICE)
    );
    expect(selectActive([second, first], ENVIRONMENT, OPTIONS, undefined, IDLE)).toStrictEqual(
      active(UNLISTED_SECOND, BOB)
    );
  });

  it('ignores ineligible connections and connections without accounts', () => {
    const connections = [
      staticConnection(WALLETCONNECT, { accounts: [BOB] }),
      environmentConnection(METAMASK, { accounts: [] }),
      environmentConnection(RABBY, { accounts: [CAROL] }),
    ];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, BOB, IDLE)).toStrictEqual(
      active(RABBY, CAROL)
    );
  });

  it('selects only the saved wallet in wallet mode', () => {
    const connections = [
      environmentConnection(METAMASK, { accounts: [ALICE] }),
      staticConnection(WALLETCONNECT, { accounts: [BOB] }),
    ];

    expect(selectActive(connections, saved(WALLETCONNECT), OPTIONS, ALICE, IDLE)).toStrictEqual(
      active(WALLETCONNECT, BOB)
    );
  });

  it('returns null when no connection is eligible and has an account', () => {
    expect(selectActive([], ENVIRONMENT, OPTIONS, undefined, IDLE)).toBeNull();
    expect(
      selectActive([staticConnection(WALLETCONNECT)], ENVIRONMENT, OPTIONS, ALICE, IDLE)
    ).toBeNull();
    expect(
      selectActive(
        [environmentConnection(METAMASK, { accounts: [] })],
        ENVIRONMENT,
        OPTIONS,
        ALICE,
        IDLE
      )
    ).toBeNull();
    expect(selectActive([environmentConnection(METAMASK)], OFF, OPTIONS, ALICE, IDLE)).toBeNull();
  });

  it('gives chainId null for an unsupported chain', () => {
    const connections = [
      environmentConnection(METAMASK, { accounts: [ALICE], networkChainId: 31337, chainId: null }),
    ];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, undefined, IDLE)).toStrictEqual(
      active(METAMASK, ALICE, { networkChainId: 31337, chainId: null })
    );
  });

  it('waits for the persisted address while an environment reconnect is pending', () => {
    const other = environmentConnection(METAMASK, { accounts: [ALICE] });
    const persisted = environmentConnection(RABBY, { accounts: [BOB] });

    expect(selectActive([other], ENVIRONMENT, OPTIONS, BOB, PENDING)).toBeNull();
    expect(selectActive([other, persisted], ENVIRONMENT, OPTIONS, BOB, PENDING)).toStrictEqual(
      active(RABBY, BOB)
    );
    expect(selectActive([other], ENVIRONMENT, OPTIONS, BOB, IDLE)).toStrictEqual(
      active(METAMASK, ALICE)
    );
  });

  it('does not wait while pending without a persisted address', () => {
    const connections = [environmentConnection(METAMASK, { accounts: [ALICE] })];

    expect(selectActive(connections, ENVIRONMENT, OPTIONS, undefined, PENDING)).toStrictEqual(
      active(METAMASK, ALICE)
    );
  });

  it('does not wait for the persisted address in wallet mode', () => {
    const connections = [environmentConnection(METAMASK, { accounts: [ALICE] })];

    expect(selectActive(connections, saved(METAMASK), OPTIONS, BOB, PENDING)).toStrictEqual(
      active(METAMASK, ALICE)
    );
  });
});

describe('nextAutoConnect', () => {
  describe('connect-succeeded', () => {
    it.each([
      { description: 'environment', autoConnect: ENVIRONMENT },
      { description: 'another saved wallet', autoConnect: saved(RABBY) },
      { description: 'off', autoConnect: OFF },
    ])('saves the wallet from $description', ({ autoConnect }) => {
      expect(nextAutoConnect(policyState(autoConnect), CONNECT_SUCCEEDED)).toStrictEqual(
        saved(METAMASK)
      );
    });

    it('saves the wallet while a reconnect is pending', () => {
      const state = policyState(ENVIRONMENT, {
        reconnect: { status: 'pending', walletId: RABBY },
      });

      expect(nextAutoConnect(state, CONNECT_SUCCEEDED)).toStrictEqual(saved(METAMASK));
    });

    it('keeps the same value when the wallet is already saved', () => {
      const state = policyState(saved(METAMASK));

      expect(nextAutoConnect(state, CONNECT_SUCCEEDED)).toBe(state.autoConnect);
    });
  });

  describe('disconnected', () => {
    it.each([
      { description: 'environment', autoConnect: ENVIRONMENT },
      { description: 'a saved wallet', autoConnect: saved(METAMASK) },
    ])('turns auto-connect off from $description', ({ autoConnect }) => {
      expect(nextAutoConnect(policyState(autoConnect), DISCONNECTED)).toStrictEqual(OFF);
    });

    it('turns auto-connect off while a reconnect is pending', () => {
      const state = policyState(saved(METAMASK), {
        reconnect: { status: 'pending', walletId: METAMASK },
      });

      expect(nextAutoConnect(state, DISCONNECTED)).toStrictEqual(OFF);
    });

    it('keeps the same value when already off', () => {
      const state = policyState(OFF);

      expect(nextAutoConnect(state, DISCONNECTED)).toBe(state.autoConnect);
    });
  });

  describe('reconnect-fallback', () => {
    it('falls back to environment when auto-connect is still the value the reconnect started with', () => {
      const state = policyState(saved(METAMASK), { reconnect: PENDING });

      expect(nextAutoConnect(state, fallbackFrom(state.autoConnect))).toStrictEqual(ENVIRONMENT);
    });

    it('falls back when auto-connect equals the starting value by value', () => {
      const state = policyState(saved(METAMASK), { reconnect: PENDING });

      expect(nextAutoConnect(state, fallbackFrom(saved(METAMASK)))).toStrictEqual(ENVIRONMENT);
    });

    it.each([
      { description: 'a newer saved wallet', autoConnect: saved(RABBY) },
      { description: 'off', autoConnect: OFF },
      { description: 'environment', autoConnect: ENVIRONMENT },
    ])('keeps $description chosen since the reconnect started', ({ autoConnect }) => {
      const state = policyState(autoConnect, { reconnect: PENDING });

      expect(nextAutoConnect(state, fallbackFrom(saved(METAMASK)))).toBe(state.autoConnect);
    });
  });

  describe('recomputed', () => {
    it('saves the active wallet in environment mode once the reconnect is idle', () => {
      const state = policyState(ENVIRONMENT, { active: active(METAMASK, ALICE) });

      expect(nextAutoConnect(state, RECOMPUTED)).toStrictEqual(saved(METAMASK));
    });

    it.each([
      {
        description: 'a reconnect is pending',
        state: policyState(ENVIRONMENT, { reconnect: PENDING, active: active(METAMASK, ALICE) }),
      },
      {
        description: 'a reconnect of a known wallet is pending',
        state: policyState(ENVIRONMENT, {
          reconnect: { status: 'pending', walletId: RABBY },
          active: active(METAMASK, ALICE),
        }),
      },
      {
        description: 'nothing is active',
        state: policyState(ENVIRONMENT),
      },
      {
        description: 'a wallet is saved',
        state: policyState(saved(RABBY), { active: active(METAMASK, ALICE) }),
      },
      {
        description: 'auto-connect is off',
        state: policyState(OFF, { active: active(METAMASK, ALICE) }),
      },
    ])('keeps the same value while $description', ({ state }) => {
      expect(nextAutoConnect(state, RECOMPUTED)).toBe(state.autoConnect);
    });
  });
});
