import {
  type Abi,
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  maxUint256,
} from 'viem';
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
// Hub.MAX_ALLOWED_SPOKE_CAP: a spoke with this add cap has no cap
const UNCAPPED = 2n ** 40n - 1n;

// the spoke refused with a reason; an empty revert is a missing function or a failed read
const isRevertWithData = (e: unknown) =>
  e instanceof BaseError &&
  e.walk(c => c instanceof ContractFunctionRevertedError && !!c.raw && c.raw !== '0x');
const isRevert = (e: unknown) =>
  e instanceof BaseError && !!e.walk(c => c instanceof ContractFunctionRevertedError);
// a function the contract doesn't have: absent; any other failure rejects the update so it retries
const absentOnRevert = (e: unknown) => {
  if (isRevert(e)) return undefined;
  throw e;
};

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

// the hub also lists its treasury and wrappers as spokes, which have no reserves
async function getReserveId(
  spoke: Address,
  hub: Address,
  assetId: bigint,
  chainId: ChainEntity['id']
): Promise<bigint | undefined> {
  const contract = fetchContract(spoke, SpokeAbi, chainId);
  try {
    return await contract.read.getReserveId([hub, assetId]);
  } catch (e) {
    // ReserveNotListed, or a listed contract whose fallback returns nothing
    if (
      isRevertWithData(e) ||
      (e instanceof BaseError && e.walk(c => c instanceof ContractFunctionZeroDataError))
    ) {
      return undefined;
    }
    if (!isRevert(e)) throw e;
    // a real spoke answers this, so the empty revert above was a failed read
    const isSpoke = await contract.read.getReserveCount().then(
      () => true,
      (countError: unknown) => {
        if (isRevert(countError)) return false;
        throw countError;
      }
    );
    if (isSpoke) throw e;
    return undefined;
  }
}

// users supply on any spoke of the hub, not only the one Beefy's strategy uses
async function findRoute(vault: VaultEntity, state: BeefyState): Promise<Route> {
  const strategy = selectVaultStrategyAddress(state, vault.id) as Address;
  const strategyContract = fetchContract(strategy, HubAssetAbi, vault.chainId);
  // spoke strategies expose the hub themselves, ERC4626 ones supply through Aave's wrapper
  const [ownHub, ownSpoke, wrapper] = await Promise.all([
    strategyContract.read.hub().catch(absentOnRevert),
    strategyContract.read.spoke().catch(absentOnRevert),
    strategyContract.read.erc4626().catch(absentOnRevert),
  ]);
  // a spoke strategy has both, so one without the other is a failed read
  if (!ownHub !== !ownSpoke)
    throw new Error(`${id} ${vault.id}: strategy has a hub or a spoke, not both`);
  const source = ownHub
    ? strategyContract
    : wrapper
      ? fetchContract(wrapper, HubAssetAbi, vault.chainId)
      : undefined;
  if (!source) throw new Error(`${id} ${vault.id}: no hub or wrapper on strategy`);
  const [hub, assetId] = await Promise.all([source.read.hub(), source.read.assetId()]);

  const hubContract = fetchContract(hub, HubAbi, vault.chainId);
  const count = await hubContract.read.getSpokeCount([assetId]);
  const listed = await Promise.all(
    Array.from({ length: Number(count) }, (_, i) =>
      hubContract.read.getSpokeAddress([assetId, BigInt(i)])
    )
  );
  // a spoke strategy only gets back the room the user frees on its own spoke
  const spokes = listed.filter(spoke => (ownSpoke ? spoke === ownSpoke : spoke !== wrapper));
  const reserveIds = await Promise.all(
    spokes.map(spoke => getReserveId(spoke, hub, assetId, vault.chainId))
  );
  const reserves = spokes.flatMap((spoke, i) => {
    const reserveId = reserveIds[i];
    return reserveId === undefined ? [] : [{ spoke, reserveId }];
  });
  if (!reserves.length) throw new Error(`${id} ${vault.id}: no spoke lists the asset`);
  return { reserves, strategy, hub, assetId, wrapper: ownHub ? undefined : wrapper };
}

// what the vault can take: the wrapper's own cap, or the add cap of the strategy's spoke
async function getRoom(
  route: Route,
  chainId: ChainEntity['id'],
  decimals: number,
  margin = true
): Promise<bigint> {
  if (!route.wrapper) {
    const hub = fetchContract(route.hub, HubAbi, chainId);
    const spoke = route.reserves[0].spoke;
    const [{ addCap }, added] = await Promise.all([
      hub.read.getSpokeConfig([route.assetId, spoke]),
      hub.read.getSpokeAddedAssets([route.assetId, spoke]),
    ]);
    // the user's withdraw frees what it moves on this spoke, so only a cap cut below usage blocks it
    return BigInt(addCap) === UNCAPPED || added < BigInt(addCap) * 10n ** BigInt(decimals)
      ? maxUint256
      : 0n;
  }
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
    const total = supplied.reduce((sum, assets) => sum + assets, 0n);
    const result = (reserve: Reserve, assets: bigint, amount = maxUint256, isPartial = false) => ({
      migrationId,
      data: {
        balance: fromWei(assets, depositToken.decimals),
        total: isPartial ? fromWei(total, depositToken.decimals) : undefined,
        symbol: depositToken.symbol,
        amount,
        ...reserve,
      },
    });
    const positions = route.reserves
      .map((reserve, i) => ({ reserve, assets: supplied[i] }))
      .filter(({ assets }) => assets > 0n)
      .sort((a, b) => (b.assets > a.assets ? 1 : b.assets < a.assets ? -1 : 0));
    if (!positions.length) return result(route.reserves[0], 0n);

    const hub = fetchContract(route.hub, HubAbi, vault.chainId);
    const [states, room, liquidity] = await Promise.all([
      Promise.all(
        positions.map(({ reserve: { spoke, reserveId } }) => {
          const spokeContract = fetchContract(spoke, SpokeAbi, vault.chainId);
          return Promise.all([
            spokeContract.read.getUserAccountData([walletAddress]),
            spokeContract.read.getReserveConfig([reserveId]),
            hub.read.getSpokeConfig([route.assetId, spoke]),
          ]);
        })
      ),
      getRoom(route, vault.chainId, depositToken.decimals),
      hub.read.getAssetLiquidity([route.assetId]),
    ]);
    // each spoke keeps its own account, so a loan on one doesn't block the others
    const position = positions.find((_, i) => {
      const [account, config, spokeConfig] = states[i];
      // pulling collateral from under a loan lowers its health factor
      if (hasDebt(account)) return false;
      // frozen still allows the withdraw, but blocks a spoke strategy supplying back into it
      if (config.paused || (config.frozen && !route.wrapper)) return false;
      return spokeConfig.active && !spokeConfig.halted;
    });
    if (!position) return result(positions[0].reserve, 0n);
    const { reserve, assets } = position;

    // move what the vault can take and the hub can pay out now, leave the rest in Aave
    // biome-ignore lint/complexity/useMathMinMax: Math.min doesn't take bigints
    const fits = room < liquidity ? room : liquidity;
    const amount = assets > fits ? fits : maxUint256;
    const moving = amount === maxUint256 ? assets : amount;
    if (moving === 0n) return result(reserve, 0n);
    // an unknown price is not a small position
    const price = selectTokenPriceByAddress(state, vault.chainId, vault.depositTokenAddress);
    if (price.gt(0) && fromWei(moving, depositToken.decimals).times(price).lt(MIN_USD)) {
      return result(reserve, 0n);
    }

    // decided here from one batch of reads, as the simulation below may hit another node
    const isPartial = total > moving;

    // reverts if it can't exit for a reason the reads above don't cover
    return fetchContract(reserve.spoke, SpokeAbi, vault.chainId)
      .simulate.withdraw([reserve.reserveId, amount, walletAddress], { account: walletAddress })
      .then(
        ({ result: [, withdrawn] }) => result(reserve, withdrawn, amount, isPartial),
        (e: unknown) => {
          if (isRevertWithData(e)) return result(reserve, 0n);
          throw e;
        }
      );
  },
  execute: buildExecute(
    id,
    async ({ vault, walletAddress, getState, t, data: { spoke, reserveId, amount } }) => {
      const state = getState();
      const route = await getRoute(vault, state);
      const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
      const spokeContract = fetchContract(spoke, SpokeAbi, vault.chainId);
      const [account, room, moving] = await Promise.all([
        spokeContract.read.getUserAccountData([walletAddress]),
        getRoom(route, vault.chainId, depositToken.decimals, false),
        amount === maxUint256
          ? spokeContract.read.getUserSuppliedAssets([reserveId, walletAddress])
          : amount,
      ]);
      // a loan taken since the card's last refresh
      if (hasDebt(account)) throw new Error(t('Migration-Error-Debt'));
      // the vault's cap may have filled since then, which would fail the deposit
      if (moving > room) throw new Error(t('Migration-Error-VaultFull'));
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
    inputs: [
      { name: 'assetId', type: 'uint256' },
      { name: 'spoke', type: 'address' },
    ],
    name: 'getSpokeAddedAssets',
    outputs: [{ name: '', type: 'uint256' }],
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
    inputs: [],
    name: 'getReserveCount',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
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
