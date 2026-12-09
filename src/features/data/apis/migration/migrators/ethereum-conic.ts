import type { Address } from 'viem';
import { ConicLpTokenStakerAbi } from '../../../../../config/abi/ConicLpTokenStakerAbi.ts';
import { bigNumberToBigInt, toWei } from '../../../../../helpers/big-number.ts';
import icon from '../../../../../images/single-assets/CNC.png?url';
import type { VaultEntity } from '../../../entities/vault.ts';
import { selectTokenByAddress } from '../../../selectors/tokens.ts';
import type { BeefyState } from '../../../store/types.ts';
import { contractCall, fetchContract, type TxCall } from '../../rpc-contract/viem-contract.ts';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import type { BuildUnstakeCallParams } from '../utils-types.ts';

const id = 'ethereum-conic';
const CONIC_LP_TOKEN_STAKER = '0xA5241560306298efb9ed80b87427e664FFff0CF9';

async function getBalance(
  vault: VaultEntity,
  walletAddress: string,
  state: BeefyState
): Promise<string> {
  const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
  const lpTokenStakerContract = fetchContract(
    CONIC_LP_TOKEN_STAKER,
    ConicLpTokenStakerAbi,
    vault.chainId
  );
  const lpContract = fetchContract(depositToken.address, ConicLpTokenStakerAbi, vault.chainId);

  const conicPoolAddress = await lpContract.read.minter();
  const balance = await lpTokenStakerContract.read.getUserBalanceForPool([
    conicPoolAddress,
    walletAddress as Address,
  ]);

  return balance.toString(10);
}

async function unstakeCall({
  vault,
  data: { balance },
  getState,
}: BuildUnstakeCallParams): Promise<TxCall> {
  const state = getState();
  const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);

  const lpContract = fetchContract(depositToken.address, ConicLpTokenStakerAbi, vault.chainId);
  const conicPoolAddress = await lpContract.read.minter();

  const amountInWei = toWei(balance, depositToken.decimals);

  return contractCall({
    address: CONIC_LP_TOKEN_STAKER as Address,
    abi: ConicLpTokenStakerAbi,
    functionName: 'unstake',
    args: [bigNumberToBigInt(amountInWei), conicPoolAddress],
  });
}

export const migrator: Migrator<typeof id> = {
  id,
  name: 'Conic Finance',
  icon,
  update: buildUpdate(id, getBalance),
  execute: buildExecute(id, unstakeCall),
};
