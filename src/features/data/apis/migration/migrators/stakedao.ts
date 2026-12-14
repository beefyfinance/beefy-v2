import type { Abi, Address } from 'viem';
import { fromWei } from '../../../../../helpers/big-number.ts';
import icon from '../../../../../images/platforms/stakedao.svg?url';
import { selectTokenByAddress } from '../../../selectors/tokens.ts';
import { selectVaultStrategyAddress } from '../../../selectors/vaults.ts';
import { contractCall, fetchContract } from '../../rpc-contract/viem-contract.ts';
import type { BaseUserData, Migrator } from '../migration-types.ts';
import { buildExecute } from '../utils.ts';

type UserData = BaseUserData & {
  shares: bigint;
  sdVault: Address;
};

const id = 'stakedao';

export const migrator: Migrator<typeof id, UserData> = {
  id,
  name: 'StakeDAO',
  icon,
  async update({ migrationId, vault, walletAddress, getState }) {
    const state = getState();
    const strategy = selectVaultStrategyAddress(state, vault.id);
    // the StakeDAO vault Beefy's strategy deposits into, which holds the same lp
    const sdVault = await fetchContract(
      strategy,
      StakeDaoStrategyAbi,
      vault.chainId
    ).read.sdVault();
    // shares are 1:1 with the lp
    const shares = await fetchContract(sdVault, StakeDaoVaultAbi, vault.chainId).read.balanceOf([
      walletAddress,
    ]);
    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);

    return {
      migrationId,
      data: {
        balance: fromWei(shares, depositToken.decimals),
        shares,
        sdVault,
      },
    };
  },
  execute: buildExecute(id, async ({ walletAddress, data: { sdVault, shares } }) =>
    contractCall({
      address: sdVault,
      abi: StakeDaoVaultAbi,
      functionName: 'redeem',
      args: [shares, walletAddress, walletAddress],
    })
  ),
};

const StakeDaoStrategyAbi = [
  {
    inputs: [],
    name: 'sdVault',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

const StakeDaoVaultAbi = [
  {
    inputs: [{ name: 'account', type: 'address' }],
    name: 'balanceOf',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { name: 'shares', type: 'uint256' },
      { name: 'receiver', type: 'address' },
      { name: 'owner', type: 'address' },
    ],
    name: 'redeem',
    outputs: [{ name: 'assets', type: 'uint256' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const satisfies Abi;
