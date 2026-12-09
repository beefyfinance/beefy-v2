import BigNumber from 'bignumber.js';
import type { Address } from 'viem';
import { BoostAbi } from '../../../../config/abi/BoostAbi.ts';
import { BIG_ZERO, bigNumberToBigInt, toWei } from '../../../../helpers/big-number.ts';
import { contractCall } from '../../apis/rpc-contract/viem-contract.ts';
import type { VaultGov } from '../../entities/vault.ts';
import {
  selectGovVaultPendingRewards,
  selectGovVaultUserStakedBalanceInDepositToken,
} from '../../selectors/balance.ts';
import { selectChainById } from '../../selectors/chains.ts';
import { selectTokenByAddress } from '../../selectors/tokens.ts';
import { selectWalletAddress } from '../../selectors/wallet.ts';
import {
  captureWalletErrors,
  selectVaultTokensToRefresh,
  sendTransaction,
  txStart,
} from './common.ts';

export const stakeGovVault = (vault: VaultGov, amount: BigNumber) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const inputToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);

    const contractAddr = vault.contractAddress;
    const rawAmount = amount.shiftedBy(inputToken.decimals).decimalPlaces(0, BigNumber.ROUND_FLOOR);

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: contractCall({
        address: contractAddr as Address,
        abi: BoostAbi,
        functionName: 'stake',
        args: [bigNumberToBigInt(rawAmount)],
      }),
      additionalData: { spender: contractAddr, amount, token: inputToken },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: vault.chainId,
        spenderAddress: contractAddr,
        tokens: selectVaultTokensToRefresh(state, vault),
        govVaultId: vault.id,
        clearInput: true,
      },
    });
  });
};
export const unstakeGovVault = (vault: VaultGov, amount: BigNumber) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const rawAmount = toWei(amount, depositToken.decimals);

    const contractAddr = vault.contractAddress;

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: contractCall({
        address: contractAddr as Address,
        abi: BoostAbi,
        functionName: 'withdraw',
        args: [bigNumberToBigInt(rawAmount)],
      }),
      additionalData: { spender: contractAddr, amount, token: depositToken },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: vault.chainId,
        spenderAddress: contractAddr,
        tokens: selectVaultTokensToRefresh(state, vault),
        govVaultId: vault.id,
        clearInput: true,
      },
    });
  });
};
export const claimGovVault = (vault: VaultGov, { clearInput = true } = {}) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      throw new Error(`Wallet not connected`);
    }

    const pendingRewards = selectGovVaultPendingRewards(state, vault.id, address).filter(r =>
      r.amount.gt(BIG_ZERO)
    );
    if (!pendingRewards.length) {
      throw new Error(`No rewards to claim`);
    }

    const { amount, token } = pendingRewards[0];

    const contractAddr = vault.contractAddress;

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: contractCall({
        address: contractAddr as Address,
        abi: BoostAbi,
        functionName: 'getReward',
      }),
      additionalData: { spender: contractAddr, amount, token },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: vault.chainId,
        spenderAddress: contractAddr,
        tokens: selectVaultTokensToRefresh(state, vault),
        govVaultId: vault.id,
        clearInput,
      },
    });
  });
};
export const exitGovVault = (vault: VaultGov) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const balanceAmount = selectGovVaultUserStakedBalanceInDepositToken(state, vault.id);
    const token = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);

    const contractAddr = vault.contractAddress;

    /**
     * withdraw() and by extension exit() will fail if already withdrawn (Cannot withdraw 0),
     * so if there is only rewards left getReward() should be called instead of exit()
     */
    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: contractCall({
        address: contractAddr as Address,
        abi: BoostAbi,
        functionName: balanceAmount.gt(0) ? 'exit' : 'getReward',
      }),
      additionalData: { spender: contractAddr, amount: balanceAmount, token },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: vault.chainId,
        spenderAddress: contractAddr,
        tokens: selectVaultTokensToRefresh(state, vault),
        govVaultId: vault.id,
        clearInput: true,
      },
    });
  });
};
