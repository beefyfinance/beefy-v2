import type { Address, Hex } from 'viem';
import type { ChainEntity } from '../entities/chain.ts';
import type { GasPricing } from '../apis/gas-prices/gas-prices.ts';
import { getGasPricer } from '../apis/instances.ts';
import { rpcClientManager } from '../apis/rpc-contract/rpc-manager.ts';
import { withTimeoutSignal } from './async-utils.ts';

type GasPriceCache = {
  chainId: ChainEntity['id'];
  promise: Promise<GasPricing>;
  timestamp: number;
};

const GAS_PRICE_TTL_MS = 30_000;
let gasPriceCache: GasPriceCache | null = null;

async function fetchGasPrice(chain: ChainEntity) {
  const api = await getGasPricer(chain);
  return api.getGasPrice();
}

/** Kick off a gas price fetch that the next getGasPriceOptions for the chain will use */
export function prefetchGasPrice(chain: ChainEntity): void {
  gasPriceCache = {
    chainId: chain.id,
    promise: fetchGasPrice(chain),
    timestamp: Date.now(),
  };
  // Suppress unhandled rejection if nobody consumes this
  gasPriceCache.promise.catch(() => {});
}

export async function getGasPriceOptions(chain: ChainEntity): Promise<GasPricing> {
  const cached = gasPriceCache?.chainId === chain.id ? gasPriceCache : null;
  if (cached) {
    gasPriceCache = null; // consume once
  }

  if (cached && Date.now() - cached.timestamp < GAS_PRICE_TTL_MS) {
    try {
      return await cached.promise;
    } catch (err) {
      console.warn('Gas price prefetch failed, fetching fresh', err);
    }
  }

  return fetchGasPrice(chain);
}

const GAS_LIMIT_TIMEOUT_MS = 3_000;
/** EIP-7825, though not every chain enforces it */
const DEFAULT_MAX_TX_GAS = 16_777_216;
/** matches the usual MetaMask and Rabby buffer, as MetaMask replaces its own with ours */
const DEFAULT_GAS_LIMIT_PERCENT = 150;

/** undefined = let the wallet decide */
export async function getGasLimit(
  chain: ChainEntity,
  to: Address,
  data: Hex,
  { account, value = 0n, ...pricing }: GasPricing & { account: Address; value?: bigint }
): Promise<bigint | undefined> {
  const client = rpcClientManager.getSingleClient(chain.id);
  try {
    return await withTimeoutSignal(GAS_LIMIT_TIMEOUT_MS, async () => {
      const [estimate, code, balance] = await Promise.all([
        client.estimateGas({ account, to, data, value }), // no fee, else the balance caps it
        client.getCode({ address: account }),
        client.getBalance({ address: account }),
      ]);
      // contract accounts don't set the gas of the outer tx (0xef0100 = 7702 EOA, which does)
      if (code && !code.startsWith('0xef0100')) {
        return undefined;
      }
      const feePerGas = 'gasPrice' in pricing ? pricing.gasPrice : pricing.maxFeePerGas;
      return bufferGasLimit(
        estimate,
        BigInt(chain.gasLimitPercent ?? DEFAULT_GAS_LIMIT_PERCENT),
        feePerGas,
        balance - value,
        BigInt(chain.maxTxGas ?? DEFAULT_MAX_TX_GAS)
      );
    });
  } catch (error) {
    console.warn('getGasLimit', error);
    return undefined;
  }
}

export function bufferGasLimit(
  estimate: bigint,
  percent: bigint,
  feePerGas: bigint,
  maxFee: bigint,
  maxTxGas: bigint
): bigint | undefined {
  const buffered = (estimate * percent) / 100n;
  const gas = buffered < maxTxGas ? buffered : maxTxGas;
  return gas >= estimate && gas * feePerGas <= maxFee ? gas : undefined;
}
