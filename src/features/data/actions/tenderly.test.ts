import type { EIP1193Provider } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IWalletConnectionApi } from '../apis/wallet/connection-types.ts';
import { captureTransactionsFromSteps } from './tenderly.ts';

const { getWalletConnectionApi } = vi.hoisted(() => ({
  getWalletConnectionApi: vi.fn<() => Promise<IWalletConnectionApi>>(),
}));

vi.mock('../apis/instances.ts', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getWalletConnectionApi,
}));

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('captureTransactionsFromSteps', () => {
  it('passes requests through to the provider with the provider as this', async () => {
    const seenThis: unknown[] = [];
    const provider = {
      request(this: unknown, _args: unknown) {
        seenThis.push(this);
        return Promise.resolve('0x1');
      },
      on() {},
      removeListener() {},
    };
    let answer: unknown;
    getWalletConnectionApi.mockResolvedValue({
      withProviderWrapper: async <T>(
        wrap: (provider: EIP1193Provider) => EIP1193Provider,
        fn: () => Promise<T>
      ) => {
        const wrapped = wrap(provider as unknown as EIP1193Provider);
        answer = await wrapped.request({ method: 'eth_chainId' });
        return fn();
      },
    } as unknown as IWalletConnectionApi);

    await captureTransactionsFromSteps([], vi.fn());

    expect(answer).toBe('0x1');
    expect(seenThis).toHaveLength(1);
    expect(seenThis[0]).toBe(provider);
  });
});
