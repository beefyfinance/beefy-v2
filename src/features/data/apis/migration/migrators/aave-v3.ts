import icon from '../../../../../images/platforms/aave.svg?url';
import { type Abi, type Address, BaseError, ContractFunctionRevertedError, maxUint256 } from 'viem';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectVaultStrategyAddress } from '../../../selectors/vaults.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract, type TxCall } from '../../rpc-contract/viem-contract.ts';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';

const id = 'aave-v3';

function getPoolAddress(vault: VaultEntity, state: BeefyState): Promise<Address> {
  const strategyAddress = selectVaultStrategyAddress(state, vault.id);
  return fetchContract(strategyAddress, AaveStrategyAbi, vault.chainId).read.lendingPool();
}

export async function getBalance(
  vault: VaultEntity,
  walletAddress: string,
  state: BeefyState
): Promise<string> {
  const pool = fetchContract(await getPoolAddress(vault, state), AavePoolAbi, vault.chainId);
  const account = walletAddress as Address;
  // a full withdraw reverts if the position can't fully exit, so only offer exits that go through
  return pool.simulate
    .withdraw([vault.depositTokenAddress as Address, maxUint256, account], { account })
    .then(
      ({ result }) => result.toString(10),
      (e: unknown) => {
        if (e instanceof BaseError && e.walk(c => c instanceof ContractFunctionRevertedError)) {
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
  const pool = await getPoolAddress(vault, getState());

  // max also takes the interest accrued since the balance was read, so no aToken dust is left
  return contractCall({
    address: pool,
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
] as const satisfies Abi;

export const migrator: Migrator<typeof id> = {
  id,
  name: 'Aave',
  icon,
  update: buildUpdate(id, getBalance, { useDepositTokenSymbol: true }),
  execute: buildExecute(id, unstakeCall),
};
