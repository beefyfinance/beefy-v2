import type { VaultEntity } from '../../entities/vault.ts';
import type BigNumber from 'bignumber.js';
import {
  captureWalletErrors,
  selectVaultTokensToRefresh,
  sendTransaction,
  txStart,
} from './common.ts';
import { selectWalletAddress } from '../../selectors/wallet.ts';
import { selectTokenByAddress } from '../../selectors/tokens.ts';
import { selectChainById } from '../../selectors/chains.ts';
import type { TxCall } from '../../apis/rpc-contract/viem-contract.ts';

export const migrateUnstake = (
  unstakeCall: TxCall,
  vault: VaultEntity,
  amount: BigNumber,
  migrationId: string
) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: unstakeCall,
      additionalData: { spender: vault.contractAddress, amount, token: depositToken },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: vault.chainId,
        spenderAddress: vault.contractAddress,
        tokens: selectVaultTokensToRefresh(state, vault),
        migrationId,
        vaultId: vault.id,
      },
    });
  });
};
