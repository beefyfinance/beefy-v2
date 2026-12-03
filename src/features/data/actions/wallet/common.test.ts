import BigNumber from 'bignumber.js';
import { createClient, custom, type EIP1193RequestFn, encodeFunctionData } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contractCall } from '../../apis/rpc-contract/viem-contract.ts';
import type { ChainEntity } from '../../entities/chain.ts';
import { StepContent } from '../../reducers/wallet/stepper-types.ts';
import type { BeefyDispatchFn } from '../../store/types.ts';
import { sendTransaction, type TxHooks, waitForWalletToSeeMined } from './common.ts';

const mocks = vi.hoisted(() => ({
  writeContract: vi.fn(),
  getGasPriceOptions: vi.fn(),
  getGasLimit: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock('../../apis/instances.ts', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getWalletConnectionApi: async () => ({
    getConnectedViemClient: async () => ({ writeContract: mocks.writeContract }),
  }),
}));

vi.mock('../../utils/gas-utils.ts', () => ({
  getGasPriceOptions: mocks.getGasPriceOptions,
  getGasLimit: mocks.getGasLimit,
}));

vi.mock('../../apis/rpc-contract/rpc-manager.ts', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  rpcClientManager: { getBatchClient: () => ({ chain: { id: 8453 } }) },
}));

vi.mock('viem/actions', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  waitForTransactionReceipt: mocks.waitForTransactionReceipt,
}));

const chainId = 8453;
const hash = `0x${'ab'.repeat(32)}` as const;
const tx = (blockNumber: string | null) => ({
  hash,
  blockNumber,
  blockHash: blockNumber ? `0x${'cd'.repeat(32)}` : null,
  transactionIndex: blockNumber ? '0x0' : null,
  from: `0x${'11'.repeat(20)}`,
  to: `0x${'22'.repeat(20)}`,
  input: '0x',
  value: '0x0',
  nonce: '0x1',
  gas: '0x5208',
  type: '0x2',
});

function wallet({
  chain = () => chainId,
  transaction,
}: {
  chain?: (call: number) => number;
  transaction: (call: number) => unknown;
}) {
  let chainCalls = 0;
  let txCalls = 0;
  const request = vi.fn(async ({ method }: { method: string }) => {
    if (method === 'eth_chainId') {
      return `0x${chain(++chainCalls).toString(16)}`;
    }
    if (method === 'eth_getTransactionByHash') {
      return transaction(++txCalls);
    }
    throw new Error(`unexpected ${method}`);
  });
  return {
    client: createClient({
      transport: custom({ request: request as unknown as EIP1193RequestFn }, { retryCount: 0 }),
    }),
    txCalls: () => txCalls,
  };
}

describe('waitForWalletToSeeMined', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves once the wallet reports a block number', async () => {
    const { client, txCalls } = wallet({ transaction: call => tx(call < 3 ? null : '0x10') });
    const done = waitForWalletToSeeMined(client, chainId, hash);
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(txCalls()).toBe(3);
  });

  it('resolves without checking the tx when the wallet is on another chain', async () => {
    const { client, txCalls } = wallet({ chain: () => 10, transaction: () => tx(null) });
    await waitForWalletToSeeMined(client, chainId, hash);
    expect(txCalls()).toBe(0);
  });

  it('resolves when the wallet switches chain while the tx is pending', async () => {
    const { client, txCalls } = wallet({
      chain: call => (call < 3 ? chainId : 10),
      transaction: () => tx(null),
    });
    const done = waitForWalletToSeeMined(client, chainId, hash);
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(txCalls()).toBe(2);
  });

  it('gives up at the timeout when the wallet keeps reporting the tx as pending', async () => {
    const { client } = wallet({ transaction: () => tx(null) });
    let settled = false;
    void waitForWalletToSeeMined(client, chainId, hash, 15_000).then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(14_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it('gives up at the timeout when the wallet never answers', async () => {
    const { client } = wallet({ transaction: () => new Promise(() => {}) });
    let settled = false;
    void waitForWalletToSeeMined(client, chainId, hash, 15_000).then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(settled).toBe(true);
  });

  it('rejects when the wallet errors', async () => {
    const { client } = wallet({
      transaction: () => {
        throw new Error('method not supported');
      },
    });
    await expect(waitForWalletToSeeMined(client, chainId, hash)).rejects.toThrow();
  });
});

describe('sendTransaction', () => {
  const account = `0x${'11'.repeat(20)}` as const;
  const call = contractCall({
    address: `0x${'22'.repeat(20)}`,
    abi: [
      {
        type: 'function',
        name: 'executeOrder',
        inputs: [],
        outputs: [],
        stateMutability: 'payable',
      },
    ],
    functionName: 'executeOrder',
    value: 5n,
  });
  const additionalData = {
    type: 'zap',
    amount: new BigNumber(0),
    token: {},
    expectedTokens: [],
    vaultId: 'vault',
  } as never;

  let log: string[];
  let throwOn: string | undefined;
  const dispatch = vi.fn((action: unknown) => {
    if (typeof action === 'function') {
      log.push('thunk');
      return;
    }
    const { type, payload } = action as {
      type: string;
      payload?: { result?: string; stepContent?: StepContent };
    };
    const entry =
      payload?.stepContent !== undefined ? `step:${StepContent[payload.stepContent]}`
      : payload?.result ? `wallet:${payload.result}`
      : type;
    log.push(entry);
    if (entry === throwOn) {
      throw new Error('reducer');
    }
  }) as unknown as BeefyDispatchFn;
  const hooks: Required<TxHooks> = {
    onSent: vi.fn(() => void log.push('onSent')),
    onMined: vi.fn(() => void log.push('onMined')),
    onError: vi.fn(({ stage }) => void log.push(`onError:${stage}`)),
  };
  const send = (extra: object = {}) =>
    sendTransaction({
      dispatch,
      chain: { id: 'base', networkChainId: chainId } as ChainEntity,
      account,
      call,
      additionalData,
      hooks,
      ...extra,
    });

  beforeEach(() => {
    log = [];
    throwOn = undefined;
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    mocks.getGasPriceOptions.mockResolvedValue({ gasPrice: 7n });
    mocks.getGasLimit.mockResolvedValue(21_000n);
    mocks.writeContract.mockImplementation(async () => {
      log.push('writeContract');
      return hash;
    });
    mocks.waitForTransactionReceipt.mockResolvedValue({ status: 'success', transactionHash: hash });
  });

  afterEach(() => vi.restoreAllMocks());

  it('asks the wallet with the gas options once they are ready', async () => {
    await send();
    expect(mocks.getGasLimit).toHaveBeenCalledWith(
      { id: 'base', networkChainId: chainId },
      call.address,
      encodeFunctionData(call),
      { gasPrice: 7n, account, value: 5n }
    );
    expect(mocks.writeContract).toHaveBeenCalledWith(
      expect.objectContaining({ ...call, gasPrice: 7n, gas: 21_000n, account, chain: { id: 8453 } })
    );
    expect(log).toEqual([
      'step:WalletTx',
      'writeContract',
      'wallet:success_pending',
      'step:WaitingTx',
      'onSent',
      'wallet:success',
      'thunk',
      'onMined',
    ]);
    expect(hooks.onSent).toHaveBeenCalledWith(hash);
    expect(hooks.onMined).toHaveBeenCalledWith({ status: 'success', transactionHash: hash });
  });

  it('resolves only once the tx is mined', async () => {
    mocks.waitForTransactionReceipt.mockReturnValue(new Promise(() => {}));
    const onSettled = vi.fn();
    void send().finally(onSettled);
    await vi.waitFor(() => expect(hooks.onSent).toHaveBeenCalled());
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('reports a revert with its receipt', async () => {
    const receipt = { status: 'reverted', transactionHash: hash };
    mocks.waitForTransactionReceipt.mockResolvedValue(receipt);
    await send();
    expect(log.slice(5)).toEqual(['wallet:error', 'step:ErrorTx', 'onError:reverted']);
    expect(hooks.onError).toHaveBeenCalledWith({ stage: 'reverted', hash, receipt });
  });

  it('reports a failed receipt lookup with the hash', async () => {
    const error = new Error('rpc');
    mocks.waitForTransactionReceipt.mockRejectedValue(error);
    await send();
    expect(log.slice(5)).toEqual(['wallet:error', 'step:ErrorTx', 'onError:receipt']);
    expect(hooks.onError).toHaveBeenCalledWith({ stage: 'receipt', hash, error });
  });

  it('reports a failure before the wallet without opening it', async () => {
    const error = new Error('rpc');
    mocks.getGasPriceOptions.mockRejectedValue(error);
    await expect(send()).resolves.toBeUndefined();
    expect(mocks.writeContract).not.toHaveBeenCalled();
    expect(log).toEqual(['wallet:error', 'step:ErrorTx', 'onError:send']);
    expect(hooks.onError).toHaveBeenCalledWith({ stage: 'send', error });
  });

  it('keeps the recovery context when the send fails', async () => {
    mocks.writeContract.mockRejectedValue(new Error('rejected'));
    await send({ additionalData: { ...(additionalData as object), recovery: true } });
    expect(log).toEqual(['step:WalletTx', 'wallet:error', 'step:RecoveryTx', 'onError:send']);
  });

  it('logs a throw from onSent or onMined and carries on', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('hook');
    vi.mocked(hooks.onSent).mockImplementationOnce(() => {
      throw error;
    });
    vi.mocked(hooks.onMined).mockImplementationOnce(() => {
      throw error;
    });
    await send();
    expect(log.slice(2)).toEqual([
      'wallet:success_pending',
      'step:WaitingTx',
      'wallet:success',
      'thunk',
    ]);
    expect(errorLog).toHaveBeenCalledWith('sendTransaction::onSent', error);
    expect(errorLog).toHaveBeenCalledWith('sendTransaction::onMined', error);
  });

  it('logs a throw from onError without reporting it over the failure', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('hook');
    vi.mocked(hooks.onError).mockImplementationOnce(() => {
      throw error;
    });
    mocks.writeContract.mockRejectedValue(new Error('rejected'));
    await send({ additionalData: { ...(additionalData as object), recovery: true } });
    expect(log).toEqual(['step:WalletTx', 'wallet:error', 'step:RecoveryTx']);
    expect(errorLog).toHaveBeenCalledWith('sendTransaction::onError', error);
  });

  it('reports a throw from the app handling with the tx context', async () => {
    throwOn = 'wallet:success';
    await expect(
      send({ additionalData: { ...(additionalData as object), recovery: true } })
    ).resolves.toBeUndefined();
    expect(log.slice(4)).toEqual(['onSent', 'wallet:success', 'wallet:error', 'step:RecoveryTx']);
    expect(hooks.onMined).not.toHaveBeenCalled();
  });
});
