import icon from '../../../../../images/platforms/aave.svg?url';
import { type Abi, type Address, BaseError, ContractFunctionRevertedError, maxUint256 } from 'viem';
import { ERC20Abi } from '../../../../../config/abi/ERC20Abi.ts';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectVaultStrategyAddress } from '../../../selectors/vaults.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract, type TxCall } from '../../rpc-contract/viem-contract.ts';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';

const id = 'aave-v3';

// ReserveConfigurationMap bits: active 56, frozen 57, paused 60
const RESERVE_ACTIVE = 1n << 56n;
const RESERVE_USABLE = RESERVE_ACTIVE | (1n << 57n) | (1n << 60n);

function getPoolAddress(vault: VaultEntity, state: BeefyState): Promise<Address> {
  const strategyAddress = selectVaultStrategyAddress(state, vault.id);
  return fetchContract(strategyAddress, AaveStrategyAbi, vault.chainId).read.lendingPool();
}

export async function getBalance(
  vault: VaultEntity,
  walletAddress: string,
  state: BeefyState
): Promise<string> {
  const strategyAddress = selectVaultStrategyAddress(state, vault.id);
  const strategy = fetchContract(strategyAddress, AaveStrategyAbi, vault.chainId);
  const [poolAddress, aTokenAddress] = await Promise.all([
    strategy.read.lendingPool(),
    strategy.read.aToken(),
  ]);
  const pool = fetchContract(poolAddress, AavePoolAbi, vault.chainId);
  const asset = vault.depositTokenAddress as Address;
  const account = walletAddress as Address;
  const [supplied, [, totalDebtBase], { data: config }, cash] = await Promise.all([
    fetchContract(aTokenAddress, ERC20Abi, vault.chainId).read.balanceOf([account]),
    pool.read.getUserAccountData([account]),
    pool.read.getConfiguration([asset]),
    fetchContract(asset, ERC20Abi, vault.chainId).read.balanceOf([aTokenAddress]),
  ]);
  // pulling collateral from under a loan lowers its health factor
  if (supplied === 0n || totalDebtBase > 0n) return '0';
  // frozen still allows the withdraw, but the vault's deposit supplies back into the reserve
  if ((config & RESERVE_USABLE) !== RESERVE_ACTIVE || cash < supplied) return '0';

  // reverts if the full balance can't exit now, for anything the reads above don't cover
  return pool.simulate.withdraw([asset, maxUint256, account], { account }).then(
    ({ result }) => result.toString(10),
    (e: unknown) => {
      // a revert without data is an RPC failure, not the pool refusing
      if (
        e instanceof BaseError &&
        e.walk(c => c instanceof ContractFunctionRevertedError && c.raw !== undefined)
      ) {
        return '0';
      }
      throw e;
    }
  );
}

export async function unstakeCall({
  vault,
  walletAddress,
  getState,
}: BuildUnstakeCallParams): Promise<TxCall> {
  const pool = fetchContract(await getPoolAddress(vault, getState()), AavePoolAbi, vault.chainId);
  const [, totalDebtBase] = await pool.read.getUserAccountData([walletAddress]);
  // a loan taken since the card's last refresh
  if (totalDebtBase > 0n) throw new Error(`${id} ${vault.id}: wallet has debt`);

  // max also takes the interest accrued since the balance was read, so no aToken dust is left
  return contractCall({
    address: pool.address,
    abi: AavePoolAbi,
    functionName: 'withdraw',
    args: [vault.depositTokenAddress as Address, maxUint256, walletAddress],
  });
}

const AaveStrategyAbi = [
  {
    inputs: [],
    name: 'lendingPool',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'aToken',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

const AavePoolAbi = [
  {
    inputs: [
      { name: 'asset', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'to', type: 'address' },
    ],
    name: 'withdraw',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ name: 'asset', type: 'address' }],
    name: 'getConfiguration',
    outputs: [{ name: '', type: 'tuple', components: [{ name: 'data', type: 'uint256' }] }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'user', type: 'address' }],
    name: 'getUserAccountData',
    outputs: [
      { name: 'totalCollateralBase', type: 'uint256' },
      { name: 'totalDebtBase', type: 'uint256' },
      { name: 'availableBorrowsBase', type: 'uint256' },
      { name: 'currentLiquidationThreshold', type: 'uint256' },
      { name: 'ltv', type: 'uint256' },
      { name: 'healthFactor', type: 'uint256' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

export const migrator: Migrator<typeof id> = {
  id,
  name: 'Aave',
  icon,
  update: buildUpdate(id, getBalance, { useDepositTokenSymbol: true }),
  execute: buildExecute(id, unstakeCall),
};
