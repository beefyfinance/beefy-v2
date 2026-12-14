import type { Abi, Address } from 'viem';
import { ERC20Abi } from '../../../../../config/abi/ERC20Abi.ts';
import { ZERO_ADDRESS } from '../../../../../helpers/addresses.ts';
import { bigNumberToBigInt, toWei } from '../../../../../helpers/big-number.ts';
import icon from '../../../../../images/single-assets/CRV.png?url';
import type { ChainEntity } from '../../../entities/chain.ts';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectTokenByAddress } from '../../../selectors/tokens.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract, type TxCall } from '../../rpc-contract/viem-contract.ts';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';

const id = 'l2-curve';

const defaultFactories: Address[] = ['0xabC000d88f23Bb45525E447528DBF656A9D55bf5'];
const crvFactories: Partial<Record<ChainEntity['id'], Address[]>> = {
  fraxtal: ['0xeF672bD94913CB6f1d2812a6e18c1fFdEd8eFf5c'],
  monad: ['0x41D2c5128A7241EC1f7CE346B162C347C19548B7'],
  plasma: ['0x41D2c5128A7241EC1f7CE346B162C347C19548B7'],
  // Base moved to a new gauge factory; older gauges stay on the first one
  base: [
    '0xabC000d88f23Bb45525E447528DBF656A9D55bf5',
    '0xe35A879E5EfB4F1Bb7F70dCF3250f2e19f096bd8',
  ],
};

const override: Record<string, string> = {
  'spell-mim-crv': '0x6d2070b13929Df15B13D96cFC509C574168988Cd',
};

async function getStakingAddress(vault: VaultEntity, _: BeefyState): Promise<string> {
  if (vault.id in override) return override[vault.id];
  const gauges = await Promise.all(
    (crvFactories[vault.chainId] ?? defaultFactories).map(factory =>
      fetchContract(factory, CurveAbi, vault.chainId).read.get_gauge_from_lp_token([
        vault.depositTokenAddress as Address,
      ])
    )
  );
  return gauges.find(gauge => gauge !== ZERO_ADDRESS) ?? ZERO_ADDRESS;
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
    abi: CurveAbi,
    functionName: 'withdraw',
    args: [bigNumberToBigInt(amountInWei)],
  });
}

const CurveAbi = [
  {
    inputs: [{ name: 'lp', type: 'address' }],
    name: 'get_gauge_from_lp_token',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: '', type: 'uint256' }],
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
