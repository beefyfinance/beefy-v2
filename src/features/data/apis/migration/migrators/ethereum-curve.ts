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
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';

const id = 'ethereum-curve';

const convexBooster = '0xF403C135812408BFbE8713b5A23a04b3D48AAE31';

async function getStakingAddress(vault: VaultEntity, state: BeefyState): Promise<string> {
  const strategyAddress = selectVaultStrategyAddress(state, vault.id);
  const strategyContract = fetchContract(strategyAddress, abi, vault.chainId);
  let gauge = ZERO_ADDRESS;
  try {
    gauge = await strategyContract.read.gauge();
  } catch {
    // old convex-only strat, get gauge by pid from booster
    try {
      const pid = await strategyContract.read.pid();
      const res = await fetchContract(convexBooster, abi, vault.chainId).read.poolInfo([pid]);
      gauge = res[2];
    } catch (err) {
      console.error(id, vault.name, 'migrator cant find gauge', err);
    }
  }
  return gauge;
}

async function getBalance(
  vault: VaultEntity,
  walletAddress: string,
  state: BeefyState
): Promise<string> {
  const stakingAddress = await getStakingAddress(vault, state);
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
  const stakingAddress = await getStakingAddress(vault, state);
  // a failed lookup would otherwise send a no-op withdraw to the zero address
  if (stakingAddress === ZERO_ADDRESS) throw new Error(`${id} ${vault.id}: gauge not found`);
  return contractCall({
    address: stakingAddress as Address,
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
    outputs: [{ name: '', type: 'uint' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: '', type: 'uint256' }],
    name: 'poolInfo',
    outputs: [
      {
        name: 'lptoken',
        type: 'address',
      },
      {
        name: 'token',
        type: 'address',
      },
      {
        name: 'gauge',
        type: 'address',
      },
      {
        name: 'crvRewards',
        type: 'address',
      },
      {
        name: 'stash',
        type: 'address',
      },
      {
        name: 'shutdown',
        type: 'bool',
      },
    ],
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
