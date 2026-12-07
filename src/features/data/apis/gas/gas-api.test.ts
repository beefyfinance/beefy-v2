import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChainEntity } from '../../entities/chain.ts';
import type { GasLimitConfig } from '../config-types.ts';
import { rpcClientManager } from '../rpc-contract/rpc-manager.ts';
import { bufferGasLimit, GasApi } from './gas-api.ts';
import { createGasPricer, type GasPricing } from './gas-prices.ts';

vi.mock(import('./gas-prices.ts'), () => ({ createGasPricer: vi.fn() }) as never);
vi.mock(
  import('../rpc-contract/rpc-manager.ts'),
  () => ({ rpcClientManager: { getSingleClient: vi.fn() } }) as never
);

const CAP = 16_777_216n;
const WALLET = '0xa55e75c4815ff39efd76c257857441d9fd99b45b';
const ROUTER = '0x0000000000000000000000000000000000000001';
const DATA = '0xf41b2db6';

const client = { estimateGas: vi.fn(), getCode: vi.fn(), getBalance: vi.fn() };
const pricer = { getGasPrice: vi.fn() };

function makeApi(gas: GasLimitConfig = {}) {
  vi.mocked(createGasPricer).mockReturnValue(pricer);
  vi.mocked(rpcClientManager.getSingleClient).mockReturnValue(client as never);
  return new GasApi({ id: 'base', gas: { type: 'standard', ...gas } } as ChainEntity);
}

function run({
  estimate = Promise.resolve(1_000_000n),
  code = undefined as string | undefined,
  balance = 10n ** 18n,
  value = undefined as bigint | undefined,
  pricing = Promise.resolve<GasPricing>({ gasPrice: 10n }),
  ...gas
}: GasLimitConfig & {
  estimate?: Promise<bigint>;
  code?: string;
  balance?: bigint;
  value?: bigint;
  pricing?: Promise<GasPricing>;
} = {}) {
  client.estimateGas.mockReturnValue(estimate);
  client.getCode.mockResolvedValue(code);
  client.getBalance.mockResolvedValue(balance);
  pricer.getGasPrice.mockReturnValue(pricing);
  return makeApi(gas).getTxGasOptions({ account: WALLET, to: ROUTER, data: DATA, value });
}

const gasOf = async (options: ReturnType<typeof run>) => (await options).gas;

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
    expect(bufferGasLimit(estimate, 15_000n, fee, max, cap)).toBe(expected);
  });
});

describe('GasApi.getTxGasOptions', () => {
  it('estimates the call for the account, without fees', async () => {
    await run({
      value: 5n,
      pricing: Promise.resolve({ maxFeePerGas: 10n, maxPriorityFeePerGas: 1n }),
    });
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

  it('returns the price with the limit', async () => {
    expect(await run()).toEqual({ gasPrice: 10n, gas: 1_500_000n });
    const pricing = { maxFeePerGas: 10n, maxPriorityFeePerGas: 1n };
    expect(await run({ pricing: Promise.resolve(pricing) })).toEqual({
      ...pricing,
      gas: 1_500_000n,
    });
  });

  it('starts the estimate without waiting for the price', async () => {
    const options = run({ pricing: new Promise(() => {}) });
    await vi.waitFor(() => expect(client.estimateGas).toHaveBeenCalled());
    void options;
  });

  it('rejects when the price fails', async () => {
    await expect(run({ pricing: Promise.reject(new Error('rpc')) })).rejects.toThrow('rpc');
  });

  it('buffers for an EOA and a 7702 EOA', async () => {
    expect(await gasOf(run())).toBe(1_500_000n);
    expect(await gasOf(run({ code: `0xef0100${WALLET.slice(2)}` }))).toBe(1_500_000n);
  });

  it('counts the value sent against the balance', async () => {
    expect(await gasOf(run({ balance: 15_000_001n, value: 1n }))).toBe(1_500_000n);
    expect(await gasOf(run({ balance: 15_000_001n, value: 2n }))).toBeUndefined();
  });

  it('checks the balance against the max fee', async () => {
    const pricing = Promise.resolve({ maxFeePerGas: 10n, maxPriorityFeePerGas: 1n });
    expect(await gasOf(run({ balance: 15_000_000n, pricing }))).toBe(1_500_000n);
    expect(await gasOf(run({ balance: 14_999_999n, pricing }))).toBeUndefined();
  });

  it('uses the chain maximum, or the default', async () => {
    expect(await gasOf(run({ limitMaximum: 1_200_000 }))).toBe(1_200_000n);
    expect(await gasOf(run({ estimate: Promise.resolve(12_000_000n) }))).toBe(CAP);
  });

  it('uses the chain safety margin', async () => {
    expect(await gasOf(run({ limitSafetyMargin: 0.1 }))).toBe(1_100_000n);
  });

  it('leaves the limit of contract accounts and reverts to the wallet', async () => {
    expect(await run({ code: '0x6080' })).toEqual({ gasPrice: 10n });
    expect(await run({ estimate: Promise.reject(new Error('revert')) })).toEqual({
      gasPrice: 10n,
    });
  });

  it('gives up on the limit after 3s', async () => {
    vi.useFakeTimers();
    const onSettled = vi.fn();
    const options = run({ estimate: new Promise(() => {}) }).finally(onSettled);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(onSettled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await options).toEqual({ gasPrice: 10n });
  });
});

describe('GasApi.prefetchPrice', () => {
  it('serves the next price once', async () => {
    const api = makeApi();
    pricer.getGasPrice.mockResolvedValueOnce({ gasPrice: 1n }).mockResolvedValue({ gasPrice: 2n });
    api.prefetchPrice();
    expect(await api.getPrice()).toEqual({ gasPrice: 1n });
    expect(await api.getPrice()).toEqual({ gasPrice: 2n });
    expect(pricer.getGasPrice).toHaveBeenCalledTimes(2);
  });

  it('is ignored after 30s', async () => {
    vi.useFakeTimers();
    const api = makeApi();
    pricer.getGasPrice.mockResolvedValueOnce({ gasPrice: 1n }).mockResolvedValue({ gasPrice: 2n });
    api.prefetchPrice();
    vi.advanceTimersByTime(30_000);
    expect(await api.getPrice()).toEqual({ gasPrice: 2n });
  });

  it('falls back to a fresh price when it failed', async () => {
    const api = makeApi();
    pricer.getGasPrice.mockRejectedValueOnce(new Error('rpc')).mockResolvedValue({ gasPrice: 2n });
    api.prefetchPrice();
    expect(await api.getPrice()).toEqual({ gasPrice: 2n });
  });
});
