import type { Abi, Address } from 'viem';
import { ERC20Abi } from '../../../../../config/abi/ERC20Abi.ts';
import { ZERO_ADDRESS } from '../../../../../helpers/addresses.ts';
import { bigNumberToBigInt, toWei } from '../../../../../helpers/big-number.ts';
import icon from '../../../../../images/single-assets/CRV.png?url';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectTokenByAddress } from '../../../selectors/tokens.ts';
import { selectVaultStrategyAddress } from '../../../selectors/vaults.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract, type TxCall } from '../../rpc-contract/viem-contract.ts';
import { convexBooster } from '../convex.ts';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';

const id = 'ethereum-curve';

const metaRegistry = '0xF98B45FA17DE75FB1aD0e7aFD971b0ca00e379fC';

// by lp from Curve's registry, so it works whatever the Beefy strategy stakes into
export async function getCurveGauge(vault: VaultEntity, state: BeefyState): Promise<Address> {
  const registry = fetchContract(metaRegistry, abi, vault.chainId);
  const pool = await registry.read.get_pool_from_lp_token([vault.depositTokenAddress as Address]);
  const gauge = pool === ZERO_ADDRESS ? ZERO_ADDRESS : await registry.read.get_gauge([pool]);
  // the registry misses lending vault tokens and some gauges; StakeDAO strategies have no gauge()
  if (gauge !== ZERO_ADDRESS || vault.platformId === 'stakedao') return gauge;
  const strategy = fetchContract(selectVaultStrategyAddress(state, vault.id), abi, vault.chainId);
  try {
    return await strategy.read.gauge();
  } catch {
    // old Convex-only strategies have no gauge(), only their Convex pid
    const pid = await strategy.read.pid();
    const [, , boosterGauge] = await fetchContract(convexBooster, abi, vault.chainId).read.poolInfo(
      [pid]
    );
    return boosterGauge;
  }
}

async function getBalance(
  vault: VaultEntity,
  walletAddress: string,
  state: BeefyState
): Promise<string> {
  const stakingAddress = await getCurveGauge(vault, state);
  if (stakingAddress === ZERO_ADDRESS) return '0';
  const stakingContract = fetchContract(stakingAddress, ERC20Abi, vault.chainId);
  const walletBalance = await stakingContract.read.balanceOf([walletAddress as Address]);
  return walletBalance.toString(10);
}

async function unstakeCall({
  vault,
  data: { balance },
  getState,
}: BuildUnstakeCallParams): Promise<TxCall> {
  const state = getState();
  const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
  const amountInWei = toWei(balance, depositToken.decimals);
  const stakingAddress = await getCurveGauge(vault, state);
  // a failed lookup would otherwise send a no-op withdraw to the zero address
  if (stakingAddress === ZERO_ADDRESS) throw new Error(`${id} ${vault.id}: gauge not found`);
  return contractCall({
    address: stakingAddress,
    abi,
    functionName: 'withdraw',
    args: [bigNumberToBigInt(amountInWei)],
  });
}

const abi = [
  {
    inputs: [],
    name: 'gauge',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'pid',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: '', type: 'uint256' }],
    name: 'poolInfo',
    outputs: [
      { name: 'lptoken', type: 'address' },
      { name: 'token', type: 'address' },
      { name: 'gauge', type: 'address' },
      { name: 'crvRewards', type: 'address' },
      { name: 'stash', type: 'address' },
      { name: 'shutdown', type: 'bool' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'lp', type: 'address' }],
    name: 'get_pool_from_lp_token',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'pool', type: 'address' }],
    name: 'get_gauge',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'amount', type: 'uint256' }],
    name: 'withdraw',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const satisfies Abi;

export const migrator: Migrator<typeof id> = {
  id,
  name: 'Curve',
  icon,
  update: buildUpdate(id, getBalance),
  execute: buildExecute(id, unstakeCall),
};
