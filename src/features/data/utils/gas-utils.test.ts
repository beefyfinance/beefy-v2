import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GasPricing } from '../apis/gas-prices/gas-prices.ts';
import { rpcClientManager } from '../apis/rpc-contract/rpc-manager.ts';
import type { ChainEntity } from '../entities/chain.ts';
import { bufferGasLimit, getGasLimit } from './gas-utils.ts';

vi.mock(import('../apis/instances.ts'), () => ({ getGasPricer: vi.fn() }) as never);
vi.mock(
  import('../apis/rpc-contract/rpc-manager.ts'),
  () => ({ rpcClientManager: { getSingleClient: vi.fn() } }) as never
);

const CAP = 16_777_216n;
const WALLET = '0xa55e75c4815ff39efd76c257857441d9fd99b45b';
const ROUTER = '0x0000000000000000000000000000000000000001';
const DATA = '0xf41b2db6';

const client = { estimateGas: vi.fn(), getCode: vi.fn(), getBalance: vi.fn() };

function run({
  estimate = Promise.resolve(1_000_000n),
  code = undefined as string | undefined,
  balance = 10n ** 18n,
  value = undefined as bigint | undefined,
  maxTxGas = undefined as number | undefined,
  gasLimitPercent = undefined as number | undefined,
  pricing = { gasPrice: 10n } as GasPricing,
} = {}) {
  client.estimateGas.mockReturnValue(estimate);
  client.getCode.mockResolvedValue(code);
  client.getBalance.mockResolvedValue(balance);
  vi.mocked(rpcClientManager.getSingleClient).mockReturnValue(client as never);
  const chain = { id: 'base', maxTxGas, gasLimitPercent } as ChainEntity;
  return getGasLimit(chain, ROUTER, DATA, { account: WALLET, value, ...pricing });
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('bufferGasLimit', () => {
  it.each([
    ['buffers by half', 1_000_000n, 1n, 10n ** 18n, CAP, 1_500_000n],
    ['clamps to the cap', 12_000_000n, 1n, 10n ** 18n, CAP, CAP],
    ['allows an estimate at the cap', CAP, 1n, 10n ** 18n, CAP, CAP],
    ['leaves an estimate above the cap', CAP + 1n, 1n, 10n ** 18n, CAP, undefined],
    ['allows exactly affordable', 1_000_000n, 2n, 3_000_000n, CAP, 1_500_000n],
    ['leaves the unaffordable', 1_000_000n, 2n, 2_999_999n, CAP, undefined],
    ['leaves a negative spendable balance', 1_000_000n, 2n, -1n, CAP, undefined],
  ])('%s', (_, estimate, fee, max, cap, expected) => {
    expect(bufferGasLimit(estimate, 150n, fee, max, cap)).toBe(expected);
  });
});

describe('getGasLimit', () => {
  it('estimates the call for the account, without fees', async () => {
    await run({ value: 5n, pricing: { maxFeePerGas: 10n, maxPriorityFeePerGas: 1n } });
    expect(rpcClientManager.getSingleClient).toHaveBeenCalledWith('base');
    expect(client.estimateGas).toHaveBeenCalledWith({
      account: WALLET,
      to: ROUTER,
      data: DATA,
      value: 5n,
    });
    expect(client.getCode).toHaveBeenCalledWith({ address: WALLET });
    expect(client.getBalance).toHaveBeenCalledWith({ address: WALLET });
  });

  it('buffers for an EOA and a 7702 EOA', async () => {
    expect(await run()).toBe(1_500_000n);
    expect(await run({ code: `0xef0100${WALLET.slice(2)}` })).toBe(1_500_000n);
  });

  it('counts the value sent against the balance', async () => {
    expect(await run({ balance: 15_000_001n, value: 1n })).toBe(1_500_000n);
    expect(await run({ balance: 15_000_001n, value: 2n })).toBeUndefined();
  });

  it('checks the balance against the max fee', async () => {
    const pricing = { maxFeePerGas: 10n, maxPriorityFeePerGas: 1n };
    expect(await run({ balance: 15_000_000n, pricing })).toBe(1_500_000n);
    expect(await run({ balance: 14_999_999n, pricing })).toBeUndefined();
  });

  it('uses the chain cap, or the default', async () => {
    expect(await run({ maxTxGas: 1_200_000 })).toBe(1_200_000n);
    expect(await run({ estimate: Promise.resolve(12_000_000n) })).toBe(CAP);
  });

  it('uses the chain buffer', async () => {
    expect(await run({ gasLimitPercent: 110 })).toBe(1_100_000n);
  });

  it('leaves contract accounts and reverts to the wallet', async () => {
    expect(await run({ code: '0x6080' })).toBeUndefined();
    expect(await run({ estimate: Promise.reject(new Error('revert')) })).toBeUndefined();
  });

  it('gives up after 3s', async () => {
    vi.useFakeTimers();
    const onSettled = vi.fn();
    const gas = run({ estimate: new Promise(() => {}) }).finally(onSettled);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(onSettled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await gas).toBeUndefined();
  });
});
