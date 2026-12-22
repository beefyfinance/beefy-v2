import BigNumber from 'bignumber.js';
import type { TFunction } from 'react-i18next';
import {
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  HttpRequestError,
  maxUint256,
} from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VaultEntity } from '../../entities/vault.ts';
import type { BeefyState } from '../../store/types.ts';

type Handler = (args: readonly unknown[]) => unknown;
type Chain = Record<string, Record<string, Handler>>;

let chain: Chain = {};
let price = new BigNumber(1);
const calls: string[] = [];

vi.mock('../rpc-contract/viem-contract.ts', () => ({
  fetchContract: (address: string) => {
    const call =
      (fn: string) =>
      async (args: readonly unknown[] = []) => {
        calls.push(`${address}.${fn}`);
        const handler = chain[address]?.[fn];
        if (!handler) throw new Error(`unmocked ${address}.${fn}`);
        return handler(args);
      };
    return {
      address,
      read: new Proxy({}, { get: (_, fn: string) => call(fn) }),
      simulate: {
        withdraw: async (args: readonly unknown[]) => ({ result: await call('withdraw')(args) }),
      },
    };
  },
  contractCall: (call: unknown) => call,
}));
vi.mock('../../selectors/tokens.ts', () => ({
  selectTokenByAddress: () => ({ symbol: 'USDC', decimals: 6 }),
  selectTokenPriceByAddress: () => price,
}));
vi.mock('./utils.ts', () => ({ buildExecute: (_id: string, unstakeCall: unknown) => unstakeCall }));
vi.mock('../../selectors/vaults.ts', () => ({
  selectVaultStrategyAddress: () => STRATEGY,
}));

const { migrator } = await import('./migrators/aave-v4.ts');

const STRATEGY = '0x0000000000000000000000000000000000000001';
const HUB = '0x0000000000000000000000000000000000000002';
const WRAPPER = '0x0000000000000000000000000000000000000003';
const SPOKE_A = '0x00000000000000000000000000000000000000a0';
const SPOKE_B = '0x00000000000000000000000000000000000000b0';
const TREASURY = '0x00000000000000000000000000000000000000c0';
const WALLET = '0x00000000000000000000000000000000000000ee';
const E6 = 1_000_000n;

// a spoke refusing with a custom error, as ReserveNotListed does
const notListed = () =>
  new ContractFunctionRevertedError({ abi: [], functionName: 'f', data: '0x2e5d6bb4' });
// what a missing function or a failed read looks like on some rpcs
const emptyRevert = () => new ContractFunctionRevertedError({ abi: [], functionName: 'f' });
// the same through a multicall, or on ethereum rpcs
const emptyRevert0x = () =>
  new ContractFunctionRevertedError({ abi: [], functionName: 'f', data: '0x' });
const throwing = (e: () => Error) => () => {
  throw e();
};

const noDebt = { borrowCount: 0n, totalDebtValueRay: 0n };
const okReserve = { paused: false, frozen: false };
const okSpoke = { active: true, halted: false, addCap: 2 ** 40 - 1 };

type SpokeSetup = { supplied: bigint; account?: typeof noDebt; reserveId?: bigint };

/** ERC4626 strategy on a hub with a treasury spoke plus the given user positions */
function wrapperChain(spokes: Record<string, SpokeSetup>, room = 1_000_000n * E6): Chain {
  const addresses = [TREASURY, WRAPPER, ...Object.keys(spokes)];
  const next: Chain = {
    [STRATEGY]: {
      erc4626: () => WRAPPER,
      hub: throwing(emptyRevert),
      spoke: throwing(emptyRevert),
    },
    [WRAPPER]: {
      hub: () => HUB,
      assetId: () => 1n,
      maxDeposit: () => room,
      totalAssets: () => 0n,
      getReserveId: throwing(emptyRevert),
      getReserveCount: throwing(emptyRevert),
    },
    [HUB]: {
      getSpokeCount: () => BigInt(addresses.length),
      getSpokeAddress: ([, i]) => addresses[Number(i)],
      getSpokeConfig: () => okSpoke,
      getAssetLiquidity: () => 10_000_000n * E6,
    },
    [TREASURY]: { getReserveId: throwing(emptyRevert), getReserveCount: throwing(emptyRevert) },
  };
  for (const [spoke, { supplied, account = noDebt, reserveId = 7n }] of Object.entries(spokes)) {
    next[spoke] = {
      getReserveId: () => reserveId,
      getReserveCount: () => 10n,
      getUserSuppliedAssets: () => supplied,
      getUserAccountData: () => account,
      getReserveConfig: () => okReserve,
      withdraw: ([, amount]) => [0n, amount === maxUint256 ? supplied : amount],
    };
  }
  return next;
}

let vaultCount = 0;
const newVault = () =>
  // a fresh vault id per call, as routes are cached per vault
  ({
    id: `v${++vaultCount}`,
    chainId: 'avax',
    depositTokenAddress: '0xusdc',
  }) as unknown as VaultEntity;
function update(vault = newVault()) {
  return migrator.update({
    migrationId: 'aave-v4',
    vault,
    walletAddress: WALLET,
    dispatch: vi.fn(),
    getState: () => ({}) as BeefyState,
  });
}
const t = ((key: string) => key) as unknown as TFunction;
async function execute(spoke: string, amount: bigint) {
  const vault = newVault();
  await update(vault);
  return migrator.execute({
    migrationId: 'aave-v4',
    vault,
    walletAddress: WALLET,
    t,
    dispatch: vi.fn(),
    getState: () => ({}) as BeefyState,
    data: { balance: new BigNumber(0), spoke, reserveId: 7n, amount } as never,
  });
}

beforeEach(() => {
  chain = {};
  price = new BigNumber(1);
  calls.length = 0;
});

describe('aave-v4 update', () => {
  it('moves the whole position when the vault has room', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    const { data } = await update();
    expect(data.balance.toString()).toBe('500');
    expect(data.total).toBeUndefined();
    expect(data.amount).toBe(maxUint256);
    expect(calls).not.toContain(`${WRAPPER}.getReserveId`);
  });

  it('reports the whole position when only part fits', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 200_000n * E6 } }, 86_548n * E6);
    const { data } = await update();
    expect(data.total?.toString()).toBe('200000');
    expect(data.balance.lt(data.total!)).toBe(true);
    expect(data.amount).toBeLessThan(200_000n * E6);
  });

  it('offers a loan-free position when the largest one has a loan', async () => {
    chain = wrapperChain({
      [SPOKE_A]: { supplied: 900n * E6, account: { borrowCount: 1n, totalDebtValueRay: 1n } },
      [SPOKE_B]: { supplied: 300n * E6, reserveId: 3n },
    });
    const { data } = await update();
    expect(data.spoke).toBe(SPOKE_B);
    expect(data.reserveId).toBe(3n);
    expect(data.balance.toString()).toBe('300');
    expect(data.total?.toString()).toBe('1200');
    expect(Object.keys(data).sort()).toEqual(
      ['amount', 'balance', 'reserveId', 'spoke', 'symbol', 'total'].sort()
    );
  });

  it('reports the whole position when the hub can pay out only part', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[HUB].getAssetLiquidity = () => 200n * E6;
    const { data } = await update();
    expect(data.amount).toBe(200n * E6);
    expect(data.total?.toString()).toBe('500');
  });

  it('keeps a frozen reserve for a wrapper strategy, which supplies elsewhere', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[SPOKE_A].getReserveConfig = () => ({ ...okReserve, frozen: true });
    expect((await update()).data.balance.toString()).toBe('500');
  });

  it.each([
    ['a paused reserve', { getReserveConfig: () => ({ ...okReserve, paused: true }) }],
    ['an inactive spoke', { getSpokeConfig: () => ({ ...okSpoke, active: false }) }],
    ['a halted spoke', { getSpokeConfig: () => ({ ...okSpoke, halted: true }) }],
  ])('hides the card for %s', async (_name, patch) => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    if ('getSpokeConfig' in patch) chain[HUB].getSpokeConfig = patch.getSpokeConfig;
    else Object.assign(chain[SPOKE_A], patch);
    expect((await update()).data.balance.isZero()).toBe(true);
  });

  it('hides the card when every position has a loan', async () => {
    const debt = { borrowCount: 1n, totalDebtValueRay: 1n };
    chain = wrapperChain({
      [SPOKE_A]: { supplied: 900n * E6, account: debt },
      [SPOKE_B]: { supplied: 300n * E6, account: debt },
    });
    expect((await update()).data.balance.isZero()).toBe(true);
  });

  it('keeps a position when the price is unknown', async () => {
    price = new BigNumber(0);
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    expect((await update()).data.balance.toString()).toBe('500');
  });

  it('hides dust when the price is known', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 5n * E6 } });
    expect((await update()).data.balance.isZero()).toBe(true);
  });

  it('throws on a failed read of a real spoke instead of dropping it', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[SPOKE_A].getReserveId = throwing(emptyRevert);
    await expect(update()).rejects.toBeInstanceOf(ContractFunctionRevertedError);
  });

  it('throws on an empty multicall revert from a real spoke', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[SPOKE_A].getReserveId = throwing(emptyRevert0x);
    await expect(update()).rejects.toBeInstanceOf(ContractFunctionRevertedError);
  });

  it('skips a listed contract that answers with no data', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[TREASURY].getReserveId = throwing(
      () => new ContractFunctionZeroDataError({ functionName: 'getReserveId' })
    );
    expect((await update()).data.spoke).toBe(SPOKE_A);
  });

  it('retries the route after a failed lookup instead of caching it', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    const vault = newVault();
    const getReserveId = chain[SPOKE_A].getReserveId;
    chain[SPOKE_A].getReserveId = throwing(emptyRevert);
    await expect(update(vault)).rejects.toBeInstanceOf(ContractFunctionRevertedError);
    chain[SPOKE_A].getReserveId = getReserveId;
    expect((await update(vault)).data.balance.toString()).toBe('500');
  });

  it('throws on a network error during the reserve lookup', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[TREASURY].getReserveId = throwing(() => new HttpRequestError({ url: 'rpc' }));
    await expect(update()).rejects.toBeInstanceOf(HttpRequestError);
  });

  it('skips a spoke that does not list the asset', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 }, [SPOKE_B]: { supplied: 1n } });
    chain[SPOKE_B].getReserveId = throwing(notListed);
    chain[SPOKE_B].getUserSuppliedAssets = throwing(() => new Error('should not be read'));
    expect((await update()).data.spoke).toBe(SPOKE_A);
  });

  it('throws when the withdraw simulation fails without a reason', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[SPOKE_A].withdraw = throwing(emptyRevert);
    await expect(update()).rejects.toBeInstanceOf(ContractFunctionRevertedError);
  });

  it('hides the card when the spoke refuses the withdraw', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[SPOKE_A].withdraw = throwing(notListed);
    expect((await update()).data.balance.isZero()).toBe(true);
  });
});

describe('aave-v4 execute', () => {
  it('withdraws when nothing changed since the card loaded', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    const call = (await execute(SPOKE_A, maxUint256)) as unknown as { args: unknown[] };
    expect(call.args).toEqual([7n, maxUint256, WALLET]);
  });

  it('refuses when a loan was taken since the card loaded', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    const vault = newVault();
    await update(vault);
    chain[SPOKE_A].getUserAccountData = () => ({ borrowCount: 1n, totalDebtValueRay: 1n });
    await expect(
      migrator.execute({
        migrationId: 'aave-v4',
        vault,
        walletAddress: WALLET,
        t,
        dispatch: vi.fn(),
        getState: () => ({}) as BeefyState,
        data: { spoke: SPOKE_A, reserveId: 7n, amount: maxUint256 } as never,
      })
    ).rejects.toThrow('Migration-Error-Debt');
  });

  it('refuses when the live position no longer fits the vault', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } }, 400n * E6);
    await expect(execute(SPOKE_A, maxUint256)).rejects.toThrow('Migration-Error-VaultFull');
  });

  it('checks a partial move against the card amount', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } }, 400n * E6);
    const call = (await execute(SPOKE_A, 300n * E6)) as unknown as { args: unknown[] };
    expect(call.args).toEqual([7n, 300n * E6, WALLET]);
  });
});

describe('aave-v4 strategy reads', () => {
  it('throws when a spoke strategy read fails instead of treating it as a wrapper', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[STRATEGY] = {
      hub: () => HUB,
      spoke: throwing(() => new HttpRequestError({ url: 'rpc' })),
      erc4626: throwing(emptyRevert),
    };
    await expect(update()).rejects.toBeInstanceOf(HttpRequestError);
  });

  it('throws when a strategy has a hub but its spoke read reverted', async () => {
    chain = wrapperChain({ [SPOKE_A]: { supplied: 500n * E6 } });
    chain[STRATEGY] = {
      hub: () => HUB,
      spoke: throwing(emptyRevert),
      erc4626: throwing(emptyRevert),
    };
    await expect(update()).rejects.toThrow('not both');
  });
});

describe('aave-v4 spoke strategy add cap', () => {
  function spokeChain(addCap: number, added: bigint): Chain {
    return {
      [STRATEGY]: {
        hub: () => HUB,
        spoke: () => SPOKE_A,
        assetId: () => 1n,
        erc4626: throwing(emptyRevert),
      },
      [HUB]: {
        getSpokeCount: () => 2n,
        getSpokeAddress: ([, i]) => [TREASURY, SPOKE_A][Number(i)],
        getSpokeConfig: () => ({ ...okSpoke, addCap }),
        getSpokeAddedAssets: () => added,
        getAssetLiquidity: () => 10_000_000n * E6,
      },
      [SPOKE_A]: {
        getReserveId: () => 7n,
        getUserSuppliedAssets: () => 500n * E6,
        getUserAccountData: () => noDebt,
        getReserveConfig: () => okReserve,
        withdraw: () => [0n, 500n * E6],
      },
    };
  }

  it('moves everything while usage is under the cap', async () => {
    chain = spokeChain(1_000, 999n * E6);
    expect((await update()).data.balance.toString()).toBe('500');
  });

  it('hides the card when the cap was cut below usage', async () => {
    chain = spokeChain(1_000, 1_000n * E6);
    expect((await update()).data.balance.isZero()).toBe(true);
  });

  it('treats the max cap as uncapped', async () => {
    chain = spokeChain(2 ** 40 - 1, 10n ** 30n);
    expect((await update()).data.balance.toString()).toBe('500');
  });
});
