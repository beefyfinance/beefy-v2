import type BigNumber from 'bignumber.js';
import type { Address } from 'viem';
import { StandardVaultAbi } from '../../../../config/abi/StandardVaultAbi.ts';
import { bigNumberToBigInt, toWei } from '../../../../helpers/big-number.ts';
import { contractCall } from '../../apis/rpc-contract/viem-contract.ts';
import { getVaultWithdrawnFromContract } from '../../apis/transact/helpers/vault.ts';
import { WalletShareSource } from '../../apis/transact/vaults/ShareSource.ts';
import type { VaultEntity, VaultStandard } from '../../entities/vault.ts';
import { selectChainById } from '../../selectors/chains.ts';
import {
  selectChainNativeToken,
  selectErc20TokenByAddress,
  selectTokenByAddress,
} from '../../selectors/tokens.ts';
import { selectWalletAddress } from '../../selectors/wallet.ts';
import {
  captureWalletErrors,
  selectVaultTokensToRefresh,
  sendTransaction,
  txStart,
} from './common.ts';

export const deposit = (vault: VaultEntity, amount: BigNumber, max: boolean) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const mooToken = selectErc20TokenByAddress(state, vault.chainId, vault.contractAddress);

    const native = selectChainNativeToken(state, vault.chainId);
    const isNativeToken = depositToken.id === native.id;
    const contractAddr = mooToken.address;
    const rawAmount = toWei(amount, depositToken.decimals);
    const contract = { address: contractAddr as Address, abi: StandardVaultAbi } as const;

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: isNativeToken
        ? contractCall({
            ...contract,
            functionName: 'depositBNB',
            value: bigNumberToBigInt(rawAmount),
          })
        : max
          ? contractCall({ ...contract, functionName: 'depositAll' })
          : contractCall({
              ...contract,
              functionName: 'deposit',
              args: [bigNumberToBigInt(rawAmount)],
            }),
      additionalData: { spender: contractAddr, amount, token: depositToken },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: vault.chainId,
        spenderAddress: contractAddr,
        tokens: selectVaultTokensToRefresh(state, vault),
        clearInput: true,
      },
    });
  });
};

export const withdraw = (vault: VaultStandard, oracleAmount: BigNumber, max: boolean) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const shareToken = selectErc20TokenByAddress(state, vault.chainId, vault.contractAddress);

    const { sharesToWithdrawWei } = await getVaultWithdrawnFromContract(
      {
        token: depositToken,
        amount: oracleAmount,
        max,
      },
      { vault, shareSource: new WalletShareSource(shareToken) },
      state,
      address
    );

    const native = selectChainNativeToken(state, vault.chainId);
    const isNativeToken = depositToken.id === native.id;
    const contract = { address: vault.contractAddress as Address, abi: StandardVaultAbi } as const;

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: isNativeToken
        ? max
          ? contractCall({ ...contract, functionName: 'withdrawAllBNB' })
          : contractCall({
              ...contract,
              functionName: 'withdrawBNB',
              args: [bigNumberToBigInt(sharesToWithdrawWei)],
            })
        : max
          ? contractCall({ ...contract, functionName: 'withdrawAll' })
          : contractCall({
              ...contract,
              functionName: 'withdraw',
              args: [bigNumberToBigInt(sharesToWithdrawWei)],
            }),
      additionalData: { spender: vault.contractAddress, amount: oracleAmount, token: depositToken },
      refreshOnSuccess: {
        chainId: vault.chainId,
        spenderAddress: vault.contractAddress,
        tokens: selectVaultTokensToRefresh(state, vault),
        walletAddress: address,
        clearInput: true,
      },
    });
  });
};
