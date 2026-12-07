import icon from '../../../../../images/single-assets/LITH.svg?url';
import type { Abi, Address } from 'viem';
import { ERC20Abi } from '../../../../../config/abi/ERC20Abi.ts';
import { ZERO_ADDRESS } from '../../../../../helpers/addresses.ts';
import { bigNumberToBigInt, toWei } from '../../../../../helpers/big-number.ts';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectTokenByAddress } from '../../../selectors/tokens.ts';
import { selectVaultStrategyAddress } from '../../../selectors/vaults.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract, type TxCall } from '../../rpc-contract/viem-contract.ts';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';

const id = 'plasma-lithos';

function getStakingAddress(vault: VaultEntity, state: BeefyState): Promise<string> {
  const strategyAddress = selectVaultStrategyAddress(state, vault.id);
  const strategy = fetchContract(strategyAddress, abi, vault.chainId);
  return strategy.read.gauge();
}

async function getBalance(
  vault: VaultEntity,
  walletAddress: string,
  state: BeefyState
): Promise<string> {
  const stakingAddress = await getStakingAddress(vault, state);
  if (stakingAddress === ZERO_ADDRESS) return '0';
  const staking = fetchContract(stakingAddress, ERC20Abi, vault.chainId);
  const walletBalance = await staking.read.balanceOf([walletAddress as Address]);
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
    inputs: [{ name: 'amount', type: 'uint256' }],
    name: 'withdraw',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const satisfies Abi;

export const migrator: Migrator<typeof id> = {
  id,
  name: 'Lithos',
  icon,
  update: buildUpdate(id, getBalance),
  execute: buildExecute(id, unstakeCall),
};
