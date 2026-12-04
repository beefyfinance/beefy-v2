import type { Address, Hex } from 'viem';
import type { ChainEntity } from '../../entities/chain.ts';
import { withTimeoutSignal } from '../../utils/async-utils.ts';
import { rpcClientManager } from '../rpc-contract/rpc-manager.ts';
import { createGasPricer, type GasPricing, type IGasPricer } from './gas-prices.ts';

export type GasLimitRequest = {
  account: Address;
  to: Address;
  data: Hex;
  value?: bigint;
};

/** gas is left out when the wallet should decide */
export type TxGasOptions = GasPricing & { gas?: bigint };

export interface IGasApi {
  /** fetch the gas price now, for the next getPrice() or getTxGasOptions() to use */
  prefetchPrice(): void;
  getPrice(): Promise<GasPricing>;
  getTxGasOptions(request: GasLimitRequest): Promise<TxGasOptions>;
}

const PREFETCH_TTL_MS = 30_000;
const LIMIT_TIMEOUT_MS = 3_000;
/** EIP-7825, though not every chain enforces it */
const DEFAULT_LIMIT_MAXIMUM = 16_777_216;
/** matches the usual MetaMask and Rabby buffer, as MetaMask replaces its own with ours */
const DEFAULT_LIMIT_SAFETY_MARGIN = 0.5;

type PrefetchedPrice = {
  promise: Promise<GasPricing>;
  timestamp: number;
};

type GasLimitInputs = {
  estimate: bigint;
  spendable: bigint;
};

export class GasApi implements IGasApi {
  protected readonly pricer: IGasPricer;
  protected readonly limitBasisPoints: bigint;
  protected readonly limitMaximum: bigint;
  protected prefetched: PrefetchedPrice | undefined;

  constructor(protected readonly chain: ChainEntity) {
    this.pricer = createGasPricer(chain);
    const margin = chain.gas.limitSafetyMargin ?? DEFAULT_LIMIT_SAFETY_MARGIN;
    this.limitBasisPoints = BigInt(Math.round((1 + margin) * 10_000));
    this.limitMaximum = BigInt(chain.gas.limitMaximum ?? DEFAULT_LIMIT_MAXIMUM);
  }

  prefetchPrice(): void {
    const promise = this.pricer.getGasPrice();
    promise.catch(() => {});
    this.prefetched = { promise, timestamp: Date.now() };
  }

  async getPrice(): Promise<GasPricing> {
    const prefetched = this.prefetched;
    this.prefetched = undefined;
    if (prefetched && Date.now() - prefetched.timestamp < PREFETCH_TTL_MS) {
      try {
        return await prefetched.promise;
      } catch (error) {
        console.warn('Gas price prefetch failed, fetching fresh', error);
      }
    }
    return this.pricer.getGasPrice();
  }

  async getTxGasOptions(request: GasLimitRequest): Promise<TxGasOptions> {
    const [pricing, inputs] = await Promise.all([this.getPrice(), this.getGasLimitInputs(request)]);
    if (!inputs) {
      return pricing;
    }
    const feePerGas = 'gasPrice' in pricing ? pricing.gasPrice : pricing.maxFeePerGas;
    const gas = bufferGasLimit(
      inputs.estimate,
      this.limitBasisPoints,
      feePerGas,
      inputs.spendable,
      this.limitMaximum
    );
    return gas === undefined ? pricing : { ...pricing, gas };
  }

  protected async getGasLimitInputs({
    account,
    to,
    data,
    value = 0n,
  }: GasLimitRequest): Promise<GasLimitInputs | undefined> {
    const client = rpcClientManager.getSingleClient(this.chain.id);
    try {
      return await withTimeoutSignal(LIMIT_TIMEOUT_MS, async () => {
        const [estimate, code, balance] = await Promise.all([
          client.estimateGas({ account, to, data, value }), // no fee, else the balance caps it
          client.getCode({ address: account }),
          client.getBalance({ address: account }),
        ]);
        // contract accounts don't set the gas of the outer tx (0xef0100 = 7702 EOA, which does)
        if (code && !code.startsWith('0xef0100')) {
          return undefined;
        }
        return { estimate, spendable: balance - value };
      });
    } catch (error) {
      console.warn('getGasLimitInputs', error);
      return undefined;
    }
  }
}

export function bufferGasLimit(
  estimate: bigint,
  basisPoints: bigint,
  feePerGas: bigint,
  maxFee: bigint,
  maxGas: bigint
): bigint | undefined {
  const buffered = (estimate * basisPoints) / 10_000n;
  const gas = buffered < maxGas ? buffered : maxGas;
  return gas >= estimate && gas * feePerGas <= maxFee ? gas : undefined;
}
