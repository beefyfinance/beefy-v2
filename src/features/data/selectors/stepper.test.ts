import BigNumber from 'bignumber.js';
import { pad, parseEventLogs, toEventSelector, toHex } from 'viem';
import type * as Viem from 'viem';
import type { Hex, Log, TransactionReceipt } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../../helpers/addresses.ts';
import type { BeefyState } from '../store/types.ts';
import {
  selectBoostClaimed,
  selectMintResult,
  selectZapReceived,
  selectZapReturned,
  selectZapUnstaked,
} from './stepper.ts';

vi.mock('viem', async importOriginal => {
  const actual = await importOriginal<typeof Viem>();
  return { ...actual, parseEventLogs: vi.fn(actual.parseEventLogs) };
});

const parseEventLogsMock = vi.mocked(parseEventLogs);

const CHAIN = 'base';
// checksummed forms, so a lookup that forgets to lowercase cannot pass by accident
const USER = '0x111111111111111111111111111111111111000B';
const BOOST_CONTRACT = '0x222222222222222222222222222222222222000D';
const REWARD_TOKEN = '0x333333333333333333333333333333333333000B';
const MINT_CONTRACT = '0x444444444444444444444444444444444444000A';
const MINT_TOKEN = '0x555555555555555555555555555555555555000A';
const ZAP_CONTRACT = '0x666666666666666666666666666666666666000D';
const DUST_TOKEN = '0x777777777777777777777777777777777777000A';
const NATIVE_ADDRESS = '0x888888888888888888888888888888888888000A';
const OTHER_CONTRACT = '0x999999999999999999999999999999999999000B';
const POOL_CONTRACT = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa000C';
const CLM_TOKEN = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb000E';

const TRANSFER_TOPIC = toEventSelector('Transfer(address,address,uint256)');
const TOKEN_RETURNED_TOPIC = toEventSelector('TokenReturned(address,uint256)');

let nextLogIndex = 0;

function baseLog(address: string, topics: Hex[], data: Hex): Log {
  return {
    // an rpc returns log.address lowercased; viem's formatters never checksum it
    address: address.toLowerCase() as Hex,
    topics,
    data,
    blockHash: pad('0x1', { size: 32 }),
    blockNumber: 1n,
    logIndex: nextLogIndex++,
    transactionHash: pad('0x2', { size: 32 }),
    transactionIndex: 0,
    removed: false,
  } as unknown as Log;
}

function transferLog(token: string, from: string, to: string, value: bigint): Log {
  return baseLog(
    token,
    [TRANSFER_TOPIC, pad(from as Hex, { size: 32 }), pad(to as Hex, { size: 32 })],
    pad(toHex(value), { size: 32 })
  );
}

function tokenReturnedLog(emitter: string, token: string, amount: bigint): Log {
  return baseLog(
    emitter,
    [TOKEN_RETURNED_TOPIC, pad(token as Hex, { size: 32 })],
    pad(toHex(amount), { size: 32 })
  );
}

function makeReceipt(logs: Log[]): TransactionReceipt {
  return {
    from: USER,
    to: MINT_CONTRACT,
    contractAddress: null,
    status: 'success',
    logs,
  } as unknown as TransactionReceipt;
}

function erc20(address: string, symbol: string) {
  return { type: 'erc20', id: symbol, symbol, chainId: CHAIN, address, decimals: 18 };
}

const NATIVE = {
  type: 'native',
  id: 'ETH',
  symbol: 'ETH',
  chainId: CHAIN,
  address: NATIVE_ADDRESS,
  decimals: 18,
};
const SHARE = erc20(MINT_CONTRACT, 'mooMOO');
const RCLM = erc20(POOL_CONTRACT, 'CLM rCLM');
const CLM = erc20(CLM_TOKEN, 'CLM');

function makeState(walletActions: unknown): BeefyState {
  return {
    entities: {
      tokens: {
        byChainId: {
          [CHAIN]: {
            native: 'ETH',
            byId: { ETH: NATIVE_ADDRESS.toLowerCase() },
            byAddress: {
              [NATIVE_ADDRESS.toLowerCase()]: NATIVE,
              [MINT_CONTRACT.toLowerCase()]: SHARE,
              [REWARD_TOKEN.toLowerCase()]: erc20(REWARD_TOKEN, 'RWD'),
              [MINT_TOKEN.toLowerCase()]: erc20(MINT_TOKEN, 'MOO'),
              [DUST_TOKEN.toLowerCase()]: erc20(DUST_TOKEN, 'DUST'),
              [POOL_CONTRACT.toLowerCase()]: RCLM,
              [CLM_TOKEN.toLowerCase()]: CLM,
            },
          },
        },
      },
      vaults: {
        byId: {
          'test-vault': {
            id: 'test-vault',
            chainId: CHAIN,
            type: 'standard',
            contractAddress: MINT_CONTRACT,
            receiptTokenAddress: MINT_CONTRACT,
            depositTokenAddress: MINT_TOKEN,
          },
          'test-pool': {
            id: 'test-pool',
            chainId: CHAIN,
            type: 'gov',
            contractType: 'multi',
            assetType: 'clm',
            contractAddress: POOL_CONTRACT,
            receiptTokenAddress: POOL_CONTRACT,
            depositTokenAddress: CLM_TOKEN,
          },
        },
        contractData: {
          byVaultId: {
            'test-vault': { pricePerFullShare: new BigNumber(1.5) },
            // a gov pool has no ppfs of its own; this one is here to prove the 1:1 path ignores it
            'test-pool': { pricePerFullShare: new BigNumber(3) },
          },
        },
      },
      zaps: { zaps: { byChainId: { [CHAIN]: { chainId: CHAIN, router: ZAP_CONTRACT } } } },
      promos: {
        byId: {
          'test-boost': {
            id: 'test-boost',
            type: 'boost',
            chainId: CHAIN,
            vaultId: 'test-vault',
            contractAddress: BOOST_CONTRACT,
          },
        },
      },
    },
    user: { walletActions },
  } as unknown as BeefyState;
}

function dispatch(state: BeefyState): BeefyState {
  return { ...state, entities: { ...state.entities } } as BeefyState;
}

function mintState(logs: Log[]) {
  return makeState({
    result: 'success',
    data: { hash: '0xabc', receipt: makeReceipt(logs) },
    additional: { amount: new BigNumber(3), token: erc20(MINT_TOKEN, 'MOO') },
  });
}

function boostState(logs: Log[]) {
  return makeState({
    result: 'success',
    data: { hash: '0xabc', receipt: makeReceipt(logs) },
    additional: {
      type: 'boost',
      amount: new BigNumber(1),
      token: erc20(REWARD_TOKEN, 'RWD'),
      boostId: 'test-boost',
      walletAddress: USER,
    },
  });
}

function zapState(logs: Log[], expectedTokens: unknown[] = [SHARE]) {
  return makeState({
    result: 'success',
    data: { hash: '0xabc', receipt: makeReceipt(logs) },
    additional: {
      type: 'zap',
      amount: new BigNumber(1),
      token: erc20(MINT_TOKEN, 'MOO'),
      vaultId: 'test-vault',
      expectedTokens,
    },
  });
}

// a fresh logs array per test: the parse memo is keyed on its identity and lives for the module
const buyLogs = () => [transferLog(MINT_TOKEN, MINT_CONTRACT, USER, 7n * 10n ** 18n)];
const claimLogs = () => [transferLog(REWARD_TOKEN, BOOST_CONTRACT, USER, 2n * 10n ** 18n)];
const dustLogs = () => [tokenReturnedLog(ZAP_CONTRACT, DUST_TOKEN, 5n * 10n ** 17n)];
const depositLogs = (shares: bigint) => [
  tokenReturnedLog(ZAP_CONTRACT, MINT_CONTRACT, shares),
  ...dustLogs(),
];

beforeEach(() => {
  parseEventLogsMock.mockClear();
});

describe('stepper success selectors', () => {
  describe('selectMintResult', () => {
    it('reads the receipt logs', () => {
      expect(selectMintResult(mintState(buyLogs()))).toEqual({
        type: 'buy',
        amount: '7',
        token: expect.objectContaining({ address: MINT_TOKEN }),
      });
    });

    it('parses the logs once however many dispatches land while the modal is open', () => {
      let state = mintState(buyLogs());
      const first = selectMintResult(state);
      for (let i = 0; i < 5; i++) {
        state = dispatch(state);
        expect(selectMintResult(state)).toEqual(first);
      }
      expect(parseEventLogsMock).toHaveBeenCalledTimes(1);
    });

    it('returns a stable reference across dispatches, so the modal does not re-render', () => {
      const state = mintState(buyLogs());
      expect(selectMintResult(dispatch(state))).toBe(selectMintResult(state));
    });

    it('re-parses when the receipt changes', () => {
      selectMintResult(mintState(buyLogs()));
      const other = selectMintResult(mintState([]));
      expect(parseEventLogsMock).toHaveBeenCalledTimes(2);
      expect(other.type).toBe('mint');
      expect(other.amount).toBe('3');
    });

    it('still throws on a wallet action that is not a success', () => {
      const idle = makeState({ result: undefined, data: undefined, additional: undefined });
      expect(() => selectMintResult(idle)).toThrow('Not wallet action success');
      // a memoized throw would be served as a value on the second read
      expect(() => selectMintResult(idle)).toThrow('Not wallet action success');
    });
  });

  describe('selectBoostClaimed', () => {
    it('reads the receipt logs', () => {
      const claimed = selectBoostClaimed(boostState(claimLogs()));
      expect(claimed).toHaveLength(1);
      expect(claimed[0].token.symbol).toBe('RWD');
      expect(claimed[0].amount.toString(10)).toBe('2');
    });

    it('parses the logs once however many dispatches land while the modal is open', () => {
      let state = boostState(claimLogs());
      const first = selectBoostClaimed(state);
      for (let i = 0; i < 5; i++) {
        state = dispatch(state);
        expect(selectBoostClaimed(state)).toEqual(first);
      }
      expect(parseEventLogsMock).toHaveBeenCalledTimes(1);
    });

    it('re-parses when the receipt changes', () => {
      selectBoostClaimed(boostState(claimLogs()));
      expect(selectBoostClaimed(boostState([]))).toHaveLength(0);
      expect(parseEventLogsMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('selectZapReturned', () => {
    it('reads the receipt logs', () => {
      const returned = selectZapReturned(zapState(dustLogs()));
      expect(returned).toHaveLength(1);
      expect(returned[0].token.symbol).toBe('DUST');
      expect(returned[0].amount.toString(10)).toBe('0.5');
    });

    it('ignores tokens returned by a contract other than the zap router', () => {
      const logs = [...dustLogs(), tokenReturnedLog(BOOST_CONTRACT, REWARD_TOKEN, 10n ** 18n)];
      const returned = selectZapReturned(zapState(logs));
      expect(returned.map(amount => amount.token.symbol)).toEqual(['DUST']);
    });

    it('parses the logs once however many dispatches land while the modal is open', () => {
      let state = zapState(dustLogs());
      const first = selectZapReturned(state);
      for (let i = 0; i < 5; i++) {
        state = dispatch(state);
        expect(selectZapReturned(state)).toEqual(first);
      }
      expect(parseEventLogsMock).toHaveBeenCalledTimes(1);
    });

    it('re-parses when the receipt changes', () => {
      selectZapReturned(zapState(dustLogs()));
      expect(selectZapReturned(zapState([]))).toHaveLength(0);
      expect(parseEventLogsMock).toHaveBeenCalledTimes(2);
    });

    it('leaves out the tokens the zap was expected to return', () => {
      const returned = selectZapReturned(zapState(depositLogs(2n * 10n ** 18n)));
      expect(returned.map(r => r.token.symbol)).toEqual(['DUST']);
    });

    it('only reads events from the configured zap router', () => {
      const logs = [tokenReturnedLog(OTHER_CONTRACT, DUST_TOKEN, 5n * 10n ** 17n)];
      expect(selectZapReturned(zapState(logs))).toHaveLength(0);
    });
  });

  describe('selectZapReceived', () => {
    it('shows the vault shares a deposit received in the deposit token', () => {
      const received = selectZapReceived(zapState(depositLogs(2n * 10n ** 18n)), 'test-vault');
      expect(received).toHaveLength(1);
      expect(received[0].token.symbol).toBe('MOO');
      // 2 shares at a ppfs of 1.5
      expect(received[0].amount.toString(10)).toBe('3');
    });

    it('shows a CLM pool receipt as the CLM it is worth, like the vault screens do', () => {
      const logs = [tokenReturnedLog(ZAP_CONTRACT, POOL_CONTRACT, 2n * 10n ** 18n)];
      const received = selectZapReceived(zapState(logs, [RCLM]), 'test-pool');
      expect(received).toHaveLength(1);
      // rCLM is 1:1 with CLM, so only the token it is reported as changes
      expect(received[0].token.symbol).toBe('CLM');
      expect(received[0].amount.toString(10)).toBe('2');
    });

    it('keeps an expected output below the dust threshold', () => {
      // a small CLM deposit mints share amounts far under 1e-8, and they are still the position
      const shares = 4060n; // 4.06e-15 at 18dp
      const state = zapState(depositLogs(shares));
      expect(selectZapReceived(state, 'test-vault')).toHaveLength(1);
      // the same amount as dust is still noise
      expect(
        selectZapReturned(zapState([tokenReturnedLog(ZAP_CONTRACT, DUST_TOKEN, shares)]))
      ).toHaveLength(0);
    });

    it('shows withdrawn tokens as they are', () => {
      const logs = [tokenReturnedLog(ZAP_CONTRACT, ZERO_ADDRESS, 4n * 10n ** 17n)];
      const received = selectZapReceived(zapState(logs, [NATIVE]), undefined);
      expect(received).toHaveLength(1);
      expect(received[0].token.symbol).toBe('ETH');
      expect(received[0].amount.toString(10)).toBe('0.4');
    });

    it('skips an expected output the router returned nothing of', () => {
      const state = zapState(depositLogs(0n));
      expect(selectZapReceived(state, 'test-vault')).toHaveLength(0);
      expect(selectZapReturned(state)).toHaveLength(1);
    });

    it('returns an equal result across dispatches without re-parsing', () => {
      let state = zapState(depositLogs(2n * 10n ** 18n));
      const first = selectZapReceived(state, 'test-vault');
      for (let i = 0; i < 5; i++) {
        state = dispatch(state);
        expect(selectZapReceived(state, 'test-vault')).toEqual(first);
      }
      expect(parseEventLogsMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('selectZapUnstaked', () => {
    const unstakeLogs = () => [
      transferLog(BOOST_CONTRACT, USER, ZAP_CONTRACT, 2n * 10n ** 18n),
      transferLog(BOOST_CONTRACT, ZAP_CONTRACT, ZERO_ADDRESS, 2n * 10n ** 18n),
      transferLog(MINT_CONTRACT, BOOST_CONTRACT, ZAP_CONTRACT, 2n * 10n ** 18n),
      transferLog(MINT_CONTRACT, USER, ZAP_CONTRACT, 4n * 10n ** 18n),
    ];

    it('reads the boost receipt the zap pulled in, as shares or the deposit token', () => {
      const state = zapState(unstakeLogs());
      const shares = selectZapUnstaked(state, 'test-boost', undefined);
      expect(shares.map(item => [item.token.symbol, item.amount.toString(10)])).toEqual([
        ['mooMOO', '2'],
      ]);
      // 2 shares at a ppfs of 1.5
      const deposit = selectZapUnstaked(state, 'test-boost', 'test-vault');
      expect(deposit.map(item => [item.token.symbol, item.amount.toString(10)])).toEqual([
        ['MOO', '3'],
      ]);
    });

    it('is empty when the wallet shares covered the withdraw', () => {
      const logs = [transferLog(MINT_CONTRACT, USER, ZAP_CONTRACT, 4n * 10n ** 18n)];
      expect(selectZapUnstaked(zapState(logs), 'test-boost', 'test-vault')).toHaveLength(0);
    });

    it('ignores the receipt a boosted deposit mints to the router', () => {
      const logs = [transferLog(BOOST_CONTRACT, ZERO_ADDRESS, ZAP_CONTRACT, 2n * 10n ** 18n)];
      expect(selectZapUnstaked(zapState(logs), 'test-boost', 'test-vault')).toHaveLength(0);
    });
  });

  it('shares one parse between the three selectors reading the same receipt', () => {
    const logs = [...buyLogs(), ...claimLogs()];
    const receiptLogs = logs;
    selectMintResult(mintState(receiptLogs));
    selectBoostClaimed(boostState(receiptLogs));
    // two ABIs over one logs array: Transfer is parsed once, TokenReturned once
    selectZapReturned(zapState(receiptLogs));
    expect(parseEventLogsMock).toHaveBeenCalledTimes(2);
  });
});
