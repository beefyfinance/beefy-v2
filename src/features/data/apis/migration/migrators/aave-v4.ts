import { type Abi, type Address, BaseError, ContractFunctionRevertedError, maxUint256 } from 'viem';
import { fromWei } from '../../../../../helpers/big-number.ts';
import icon from '../../../../../images/platforms/aave-v4.svg?url';
import type { ChainEntity } from '../../../entities/chain.ts';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectTokenByAddress, selectTokenPriceByAddress } from '../../../selectors/tokens.ts';
import { selectVaultStrategyAddress } from '../../../selectors/vaults.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract } from '../../rpc-contract/viem-contract.ts';
import type { BaseUserData, Migrator } from '../migration-types.ts';
import { buildExecute } from '../utils.ts';

type Reserve = { spoke: Address; reserveId: bigint };
type Route = {
  reserves: Reserve[];
  strategy: Address;
  hub: Address;
  assetId: bigint;
  wrapper: Address | undefined;
};
type UserData = BaseUserData & Reserve & { amount: bigint };

const id = 'aave-v4';

// below this the gas outweighs the move, e.g. dust or a sliver of freed wrapper room
const MIN_USD = 10;

const isRevert = (e: unknown) =>
  e instanceof BaseError && !!e.walk(c => c instanceof ContractFunctionRevertedError);

const routesByVault = new Map<string, Promise<Route>>();

// spokes for a hub asset rarely change, so look them up once per vault and session
function getRoute(vault: VaultEntity, state: BeefyState): Promise<Route> {
  let route = routesByVault.get(vault.id);
  if (!route) {
    route = findRoute(vault, state);
    routesByVault.set(vault.id, route);
    route.catch(() => routesByVault.delete(vault.id));
  }
  return route;
}

// users supply on any spoke of the hub, not only the one Beefy's strategy uses
async function findRoute(vault: VaultEntity, state: BeefyState): Promise<Route> {
  const strategy = selectVaultStrategyAddress(state, vault.id) as Address;
  const strategyContract = fetchContract(strategy, HubAssetAbi, vault.chainId);
  // spoke strategies expose the hub themselves, ERC4626 ones supply through Aave's wrapper
  const [ownHub, ownSpoke, wrapper] = await Promise.all([
    strategyContract.read.hub().catch(() => undefined),
    strategyContract.read.spoke().catch(() => undefined),
    strategyContract.read.erc4626().catch(() => undefined),
  ]);
  const source = ownHub
    ? strategyContract
    : wrapper
      ? fetchContract(wrapper, HubAssetAbi, vault.chainId)
      : undefined;
  if (!source) throw new Error(`${id} ${vault.id}: no hub or wrapper on strategy`);
  const [hub, assetId] = await Promise.all([source.read.hub(), source.read.assetId()]);

  const hubContract = fetchContract(hub, HubAbi, vault.chainId);
  const count = await hubContract.read.getSpokeCount([assetId]);
  const spokes = await Promise.all(
    Array.from({ length: Number(count) }, (_, i) =>
      hubContract.read.getSpokeAddress([assetId, BigInt(i)])
    )
  );
  // wrappers and treasury spokes are listed too but have no reserves
  const reserveIds = await Promise.all(
    spokes.map(spoke =>
      fetchContract(spoke, SpokeAbi, vault.chainId)
        .read.getReserveId([hub, assetId])
        .catch((e: unknown) => {
          if (isRevert(e)) return undefined;
          throw e;
        })
    )
  );
  const reserves = spokes.flatMap((spoke, i) => {
    const reserveId = reserveIds[i];
    // a spoke strategy only gets back the room the user frees on its own spoke
    if (ownSpoke && spoke !== ownSpoke) return [];
    return reserveId === undefined ? [] : [{ spoke, reserveId }];
  });
  if (!reserves.length) throw new Error(`${id} ${vault.id}: no spoke lists the asset`);
  return { reserves, strategy, hub, assetId, wrapper: ownHub ? undefined : wrapper };
}

// a wrapper has its own cap; a spoke strategy reuses the room the user's withdraw frees
async function getRoom(route: Route, chainId: ChainEntity['id'], margin = true): Promise<bigint> {
  if (!route.wrapper) return maxUint256;
  const wrapper = fetchContract(route.wrapper, WrapperAbi, chainId);
  const [room, total] = await Promise.all([
    wrapper.read.maxDeposit([route.strategy]),
    wrapper.read.totalAssets(),
  ]);
  // the card leaves room for the interest the wrapper earns before the deposit lands
  const keep = margin ? total / 1000n : 0n;
  return room > keep ? room - keep : 0n;
}

const hasDebt = (account: { borrowCount: bigint; totalDebtValueRay: bigint }) =>
  account.borrowCount > 0n || account.totalDebtValueRay > 0n;

export const migrator: Migrator<typeof id, UserData> = {
  id,
  name: 'Aave',
  icon,
  async update({ migrationId, vault, walletAddress, getState }) {
    const state = getState();
    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const route = await getRoute(vault, state);
    const supplied = await Promise.all(
      route.reserves.map(({ spoke, reserveId }) =>
        fetchContract(spoke, SpokeAbi, vault.chainId).read.getUserSuppliedAssets([
          reserveId,
          walletAddress,
        ])
      )
    );
    const largest = supplied.reduce((best, assets, i) => (assets > supplied[best] ? i : best), 0);
    const reserve = route.reserves[largest];
    const result = (assets: bigint, amount = maxUint256) => ({
      migrationId,
      data: {
        balance: fromWei(assets, depositToken.decimals),
        symbol: depositToken.symbol,
        amount,
        ...reserve,
      },
    });
    if (supplied[largest] === 0n) return result(0n);

    const spoke = fetchContract(reserve.spoke, SpokeAbi, vault.chainId);
    const hub = fetchContract(route.hub, HubAbi, vault.chainId);
    const [account, config, spokeConfig, room, liquidity] = await Promise.all([
      spoke.read.getUserAccountData([walletAddress]),
      spoke.read.getReserveConfig([reserve.reserveId]),
      hub.read.getSpokeConfig([route.assetId, reserve.spoke]),
      getRoom(route, vault.chainId),
      hub.read.getAssetLiquidity([route.assetId]),
    ]);
    // pulling collateral from under a loan lowers its health factor
    if (hasDebt(account)) return result(0n);
    // frozen still allows the withdraw, but blocks a spoke strategy supplying back into it
    if (config.paused || (config.frozen && !route.wrapper)) return result(0n);
    if (!spokeConfig.active || spokeConfig.halted) return result(0n);
    // move what the vault can take and the hub can pay out now, leave the rest in Aave
    // biome-ignore lint/complexity/useMathMinMax: Math.min doesn't take bigints
    const fits = room < liquidity ? room : liquidity;
    const amount = supplied[largest] > fits ? fits : maxUint256;
    const moving = amount === maxUint256 ? supplied[largest] : amount;
    const price = selectTokenPriceByAddress(state, vault.chainId, vault.depositTokenAddress);
    if (fromWei(moving, depositToken.decimals).times(price).lt(MIN_USD)) return result(0n);

    // reverts if it can't exit for a reason the reads above don't cover
    return spoke.simulate
      .withdraw([reserve.reserveId, amount, walletAddress], { account: walletAddress })
      .then(
        ({ result: [, assets] }) => result(assets, amount),
        (e: unknown) => {
          // a revert without data is an RPC failure, not the spoke refusing
          if (
            e instanceof BaseError &&
            e.walk(c => c instanceof ContractFunctionRevertedError && c.raw !== undefined)
          ) {
            return result(0n);
          }
          throw e;
        }
      );
  },
  execute: buildExecute(
    id,
    async ({ vault, walletAddress, getState, data: { spoke, reserveId, amount } }) => {
      const route = await getRoute(vault, getState());
      const spokeContract = fetchContract(spoke, SpokeAbi, vault.chainId);
      const [account, room, moving] = await Promise.all([
        spokeContract.read.getUserAccountData([walletAddress]),
        getRoom(route, vault.chainId, false),
        amount === maxUint256
          ? spokeContract.read.getUserSuppliedAssets([reserveId, walletAddress])
          : amount,
      ]);
      // a loan taken since the card's last refresh
      if (hasDebt(account)) throw new Error(`${id} ${vault.id}: wallet has debt`);
      // someone may have filled the vault's cap since then, which would fail the deposit
      if (moving > room) throw new Error(`${id} ${vault.id}: vault cap reached`);
      return contractCall({
        address: spoke,
        abi: SpokeAbi,
        functionName: 'withdraw',
        args: [reserveId, amount, walletAddress],
      });
    }
  ),
};

const HubAssetAbi = [
  {
    inputs: [],
    name: 'spoke',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'hub',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'assetId',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'erc4626',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

const WrapperAbi = [
  {
    inputs: [{ name: 'receiver', type: 'address' }],
    name: 'maxDeposit',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'totalAssets',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

const HubAbi = [
  {
    inputs: [
      { name: 'assetId', type: 'uint256' },
      { name: 'spoke', type: 'address' },
    ],
    name: 'getSpokeConfig',
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'addCap', type: 'uint40' },
          { name: 'drawCap', type: 'uint40' },
          { name: 'riskPremiumThreshold', type: 'uint24' },
          { name: 'active', type: 'bool' },
          { name: 'halted', type: 'bool' },
        ],
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'assetId', type: 'uint256' }],
    name: 'getAssetLiquidity',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'assetId', type: 'uint256' }],
    name: 'getSpokeCount',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { name: 'assetId', type: 'uint256' },
      { name: 'index', type: 'uint256' },
    ],
    name: 'getSpokeAddress',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

const SpokeAbi = [
  {
    inputs: [
      { name: 'hub', type: 'address' },
      { name: 'assetId', type: 'uint256' },
    ],
    name: 'getReserveId',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { name: 'reserveId', type: 'uint256' },
      { name: 'user', type: 'address' },
    ],
    name: 'getUserSuppliedAssets',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'user', type: 'address' }],
    name: 'getUserAccountData',
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'riskPremium', type: 'uint256' },
          { name: 'avgCollateralFactor', type: 'uint256' },
          { name: 'healthFactor', type: 'uint256' },
          { name: 'totalCollateralValue', type: 'uint256' },
          { name: 'totalDebtValueRay', type: 'uint256' },
          { name: 'activeCollateralCount', type: 'uint256' },
          { name: 'borrowCount', type: 'uint256' },
        ],
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'reserveId', type: 'uint256' }],
    name: 'getReserveConfig',
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'collateralRisk', type: 'uint24' },
          { name: 'paused', type: 'bool' },
          { name: 'frozen', type: 'bool' },
          { name: 'borrowable', type: 'bool' },
          { name: 'receiveSharesEnabled', type: 'bool' },
        ],
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { name: 'reserveId', type: 'uint256' },
      { name: 'amount', type: 'uint256' },
      { name: 'onBehalfOf', type: 'address' },
    ],
    name: 'withdraw',
    outputs: [
      { name: '', type: 'uint256' },
      { name: '', type: 'uint256' },
    ],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const satisfies Abi;
