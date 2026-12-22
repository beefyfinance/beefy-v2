import BigNumber from 'bignumber.js';
import type { TFunction } from 'react-i18next';
import {
  type Address,
  encodeAbiParameters,
  encodeEventTopics,
  HttpRequestError,
  parseAbi,
  type TransactionReceipt,
} from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VaultEntity } from '../../entities/vault.ts';
import type { BeefyState } from '../../store/types.ts';

type Log = TransactionReceipt['logs'][number];

const chain = { paused: false as boolean | Error, allowance: new BigNumber(0) };
const deposits: BigNumber[] = [];
let onMined: ((receipt: { logs: Log[] }) => void) | undefined;
const approvals: BigNumber[] = [];

vi.mock('../rpc-contract/viem-contract.ts', () => ({
  fetchContract: () => ({
    read: {
      paused: async () => {
        if (chain.paused instanceof Error) throw chain.paused;
        return chain.paused;
      },
    },
  }),
}));
vi.mock('../../selectors/vaults.ts', () => ({ selectVaultStrategyAddress: () => '0xstrategy' }));
vi.mock('../../selectors/tokens.ts', () => ({
  selectTokenByAddress: () => ({ type: 'erc20', address: TOKEN, decimals: 6, chainId: 'base' }),
}));
vi.mock('../../selectors/allowances.ts', () => ({
  selectAllowanceByTokenAddress: () => chain.allowance,
}));
vi.mock('../../actions/allowance.ts', () => ({
  fetchAllowanceAction: () => ({ type: 'allowance' }),
}));
vi.mock('../../actions/wallet/approval.ts', async importOriginal => ({
  ...(await importOriginal<object>()),
  approve: (_token: unknown, _spender: unknown, amount: BigNumber) => {
    approvals.push(amount);
    return { type: 'approve' };
  },
}));
vi.mock('../../actions/wallet/migrate.ts', () => ({
  migrateUnstake: (
    _call: unknown,
    _vault: unknown,
    _amount: unknown,
    _id: unknown,
    hook: never
  ) => {
    onMined = hook;
    return { type: 'unstake' };
  },
}));
vi.mock('../../actions/wallet/standard.ts', () => ({
  deposit: (_vault: unknown, amount: BigNumber) => {
    deposits.push(amount);
    return { type: 'deposit' };
  },
}));
vi.mock('../../actions/wallet/common.ts', () => ({
  // the real one turns a throw into the stepper's error screen
  captureWalletErrors: (fn: (d: unknown) => Promise<void>) => fn,
}));

const { buildExecute, getReceivedAmount } = await import('./utils.ts');

const TOKEN: Address = '0x00000000000000000000000000000000000000aa';
const OTHER: Address = '0x00000000000000000000000000000000000000bb';
const WALLET: Address = '0x00000000000000000000000000000000000000ee';
const POOL: Address = '0x0000000000000000000000000000000000000011';
const abi = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)']);

function transfer(token: Address, from: Address, to: Address, value: bigint): Log {
  return {
    address: token,
    topics: encodeEventTopics({ abi, eventName: 'Transfer', args: { from, to } }),
    data: encodeAbiParameters([{ type: 'uint256' }], [value]),
  } as unknown as Log;
}

describe('getReceivedAmount', () => {
  it('sums the token sent to the wallet', () => {
    const logs = [transfer(TOKEN, POOL, WALLET, 100n), transfer(TOKEN, POOL, WALLET, 5n)];
    expect(getReceivedAmount(logs, TOKEN, WALLET)).toBe(105n);
  });

  it('ignores other tokens and other recipients', () => {
    const logs = [
      transfer(OTHER, POOL, WALLET, 100n),
      transfer(TOKEN, POOL, POOL, 100n),
      transfer(TOKEN, POOL, WALLET, 7n),
    ];
    expect(getReceivedAmount(logs, TOKEN, WALLET)).toBe(7n);
  });

  it('nets out what the wallet sent in the same tx', () => {
    const logs = [transfer(TOKEN, POOL, WALLET, 100n), transfer(TOKEN, WALLET, POOL, 30n)];
    expect(getReceivedAmount(logs, TOKEN, WALLET)).toBe(70n);
  });

  it('matches addresses in any case', () => {
    const upper = (a: Address) => `0x${a.slice(2).toUpperCase()}` as Address;
    const logs = [transfer(upper(TOKEN), POOL, WALLET, 9n)];
    expect(getReceivedAmount(logs, TOKEN, upper(WALLET))).toBe(9n);
  });

  it('is zero when nothing reached the wallet', () => {
    expect(getReceivedAmount([], TOKEN, WALLET)).toBe(0n);
    expect(getReceivedAmount([transfer(TOKEN, POOL, POOL, 1n)], TOKEN, WALLET)).toBe(0n);
  });
});

describe('buildExecute', () => {
  const t = ((key: string) => key) as unknown as TFunction;
  const execute = buildExecute('m', async () => ({ address: POOL }) as never);
  const run = () =>
    execute({
      migrationId: 'm',
      vault: { id: 'v', chainId: 'base', contractAddress: '0xvault' } as unknown as VaultEntity,
      walletAddress: WALLET,
      t,
      dispatch: vi.fn(async (a: unknown) => (typeof a === 'function' ? a(vi.fn()) : a)) as never,
      getState: () => ({}) as BeefyState,
      data: { balance: new BigNumber(100) },
    });
  const depositStep = async (steps: Awaited<ReturnType<typeof run>>['steps']) => {
    const step = steps.find(s => s.step === 'deposit')!;
    await step.action(
      async (a: unknown) => a,
      () => ({}),
      undefined
    );
  };

  beforeEach(() => {
    Object.assign(chain, { paused: false, allowance: new BigNumber(0) });
    deposits.length = 0;
    approvals.length = 0;
    onMined = undefined;
  });

  it('refuses before any tx when the vault strategy is paused', async () => {
    chain.paused = true;
    await expect(run()).rejects.toThrow('Migration-Error-Paused');
  });

  it('deposits what the unstake paid out, not the card balance', async () => {
    const { steps } = await run();
    expect(steps.map(s => s.step)).toEqual(['migration', 'approve', 'deposit']);
    onMined!({ logs: [transfer(TOKEN, POOL, WALLET, 120_500_000n)] });
    await depositStep(steps);
    expect(deposits.map(String)).toEqual(['120.5']);
  });

  it('fails before any tx when the paused read fails', async () => {
    chain.paused = new HttpRequestError({ url: 'rpc' });
    await expect(run()).rejects.toBeInstanceOf(HttpRequestError);
  });

  it('skips the approval when an earlier app approval was partly used', async () => {
    // the app approves 8e27 wei, and each deposit lowers it
    chain.allowance = new BigNumber('8e21').minus(5000);
    const { steps } = await run();
    expect(steps.map(s => s.step)).toEqual(['migration', 'deposit']);
  });

  it('approves when a custom cap covers the balance but maybe not what the unstake pays', async () => {
    chain.allowance = new BigNumber(100);
    const { steps } = await run();
    expect(steps.map(s => s.step)).toEqual(['migration', 'approve', 'deposit']);
    expect(approvals[0].gte(120.5)).toBe(true);
  });

  it('never deposits when the wallet sent more than it received', async () => {
    const { steps } = await run();
    onMined!({ logs: [transfer(TOKEN, POOL, WALLET, 5n), transfer(TOKEN, WALLET, POOL, 9n)] });
    await expect(depositStep(steps)).rejects.toThrow('Migration-Error-NothingReceived');
    expect(deposits).toEqual([]);
  });

  it('never deposits 0 when the unstake paid nothing to the wallet', async () => {
    const { steps } = await run();
    onMined!({ logs: [transfer(TOKEN, POOL, POOL, 5n)] });
    await expect(depositStep(steps)).rejects.toThrow('Migration-Error-NothingReceived');
    expect(deposits).toEqual([]);
  });

  it('never deposits when the unstake receipt was not seen', async () => {
    const { steps } = await run();
    await expect(depositStep(steps)).rejects.toThrow('Migration-Error-NothingReceived');
    expect(deposits).toEqual([]);
  });
});
