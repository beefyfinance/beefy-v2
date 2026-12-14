import type { Abi, Address } from 'viem';
import { ERC20Abi } from '../../../../../config/abi/ERC20Abi.ts';
import { ZERO_ADDRESS } from '../../../../../helpers/addresses.ts';
import { bigNumberToBigInt, toWei } from '../../../../../helpers/big-number.ts';
import icon from '../../../../../images/single-assets/CVX.png?url';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectTokenByAddress } from '../../../selectors/tokens.ts';
import { selectVaultStrategyAddress } from '../../../selectors/vaults.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract, type TxCall } from '../../rpc-contract/viem-contract.ts';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';
import { getCurveGauge } from './ethereum-curve.ts';

const id = 'ethereum-convex';

const convexVoterProxy = '0x989AEb4d175e16225E39E87d0D97A3360524AD80';
const convexBooster = '0xF403C135812408BFbE8713b5A23a04b3D48AAE31';

// pools whose gauge has no Convex stash set yet
const override: Record<string, Address> = {
  'curve-link-stlink-ng': '0x9C3EeFf60d4CBfE199D3fC15Fd3a4456EEaa961C',
  'stakedao-frxusd-trusd': '0x866eEC4dd89FdE0F53179d3dD6Cdb3aC48Ae3287',
};

// Convex strategies know their pool; Curve and StakeDAO ones need it found from the lp's Curve gauge
async function getRewardPool(vault: VaultEntity, state: BeefyState): Promise<Address> {
  if (vault.id in override) return override[vault.id];
  if (vault.platformId === 'convex') {
    const strategy = selectVaultStrategyAddress(state, vault.id);
    const rewardPool = await fetchContract(
      strategy,
      ConvexStrategyAbi,
      vault.chainId
    ).read.rewardPool();
    if (rewardPool !== ZERO_ADDRESS) return rewardPool;
  }
  const gauge = await getCurveGauge(vault, state);
  if (gauge === ZERO_ADDRESS) return ZERO_ADDRESS;
  const gaugeContract = fetchContract(gauge, ConvexLookupAbi, vault.chainId);
  const stash = await gaugeContract.read.rewards_receiver([convexVoterProxy]);
  // unset until Convex's first earmark on the pool
  if (stash === ZERO_ADDRESS) return ZERO_ADDRESS;
  const pid = await fetchContract(stash, ConvexLookupAbi, vault.chainId).read.pid();
  const booster = fetchContract(convexBooster, ConvexLookupAbi, vault.chainId);
  const [lpToken, , , crvRewards] = await booster.read.poolInfo([pid]);
  return lpToken.toLowerCase() === vault.depositTokenAddress.toLowerCase()
    ? crvRewards
    : ZERO_ADDRESS;
}

// single-asset Curve lending tokens stake in a Convex pool like lps
const stakedTokens = ['CVX', 'cvxCRV', 'cvxFXN', 'cvxFXS', 'cvxFPIS'];

function isStakedToken(vault: VaultEntity): boolean {
  return vault.assetIds.length === 1 && stakedTokens.includes(vault.assetIds[0]);
}

function getStakingAddress(vault: VaultEntity, state: BeefyState): Promise<Address> {
  if (!isStakedToken(vault)) return getRewardPool(vault, state);
  const strategyAddress = selectVaultStrategyAddress(state, vault.id);
  const strategy = fetchContract(strategyAddress, ConvexStrategyAbi, vault.chainId);
  return vault.assetIds[0] === 'cvxCRV' ? strategy.read.stakedCvxCrv() : strategy.read.staking();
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
  if (stakingAddress === ZERO_ADDRESS) throw new Error(`${id} ${vault.id}: reward pool not found`);
  const contract = { address: stakingAddress, abi: ConvexAbi } as const;

  if (isStakedToken(vault)) {
    if (vault.assetIds[0] === 'CVX') {
      return contractCall({
        ...contract,
        functionName: 'withdraw',
        args: [bigNumberToBigInt(amountInWei), false],
      });
    }
    return contractCall({
      ...contract,
      functionName: 'withdraw',
      args: [bigNumberToBigInt(amountInWei)],
    });
  } else {
    return contractCall({ ...contract, functionName: 'withdrawAllAndUnwrap', args: [true] });
  }
}

const ConvexStrategyAbi = [
  {
    inputs: [],
    name: 'rewardPool',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'stakedCvxCrv',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'staking',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

const ConvexLookupAbi = [
  {
    inputs: [{ name: 'user', type: 'address' }],
    name: 'rewards_receiver',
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
] as const satisfies Abi;

const ConvexAbi = [
  {
    inputs: [{ internalType: 'uint256', name: 'amount', type: 'uint256' }],
    name: 'withdraw',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'uint256', name: '_amount', type: 'uint256' },
      { internalType: 'bool', name: 'claim', type: 'bool' },
    ],
    name: 'withdraw',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'bool', name: 'claim', type: 'bool' }],
    name: 'withdrawAllAndUnwrap',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const satisfies Abi;

export const migrator: Migrator<typeof id> = {
  id,
  name: 'Convex',
  icon,
  update: buildUpdate(id, getBalance),
  execute: buildExecute(id, unstakeCall),
};
