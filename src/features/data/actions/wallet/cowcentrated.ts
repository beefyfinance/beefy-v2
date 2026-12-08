import type BigNumber from 'bignumber.js';
import type { Address } from 'viem';
import { BeefyCowcentratedLiquidityVaultAbi } from '../../../../config/abi/BeefyCowcentratedLiquidityVaultAbi.ts';
import { toWeiString } from '../../../../helpers/big-number.ts';
import { contractCall } from '../../apis/rpc-contract/viem-contract.ts';
import { slipAllBy } from '../../apis/transact/helpers/amounts.ts';
import type { VaultCowcentrated } from '../../entities/vault.ts';
import { selectChainById } from '../../selectors/chains.ts';
import { selectTokenByAddress } from '../../selectors/tokens.ts';
import { selectTransactSelectedQuote, selectTransactSlippage } from '../../selectors/transact.ts';
import { selectWalletAddress } from '../../selectors/wallet.ts';
import {
  captureWalletErrors,
  selectVaultTokensToRefresh,
  sendTransaction,
  txStart,
} from './common.ts';

export const v3Deposit = (
  vault: VaultCowcentrated,
  amountToken0: BigNumber,
  amountToken1: BigNumber
) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const tokens = vault.depositTokenAddresses.map(address =>
      selectTokenByAddress(state, vault.chainId, address)
    );
    const rawAmounts = [amountToken0, amountToken1].map((amount, i) =>
      toWeiString(amount, tokens[i].decimals)
    );

    const estimatedLiquidity = toWeiString(
      selectTransactSelectedQuote(state)?.outputs[0].amount.times(0.99),
      18
    );
    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call: contractCall({
        address: vault.contractAddress as Address,
        abi: BeefyCowcentratedLiquidityVaultAbi,
        functionName: 'deposit',
        args: [BigInt(rawAmounts[0]), BigInt(rawAmounts[1]), BigInt(estimatedLiquidity)],
      }),
      additionalData: {
        spender: vault.contractAddress,
        amount: selectTransactSelectedQuote(state)?.outputs[0].amount,
        token: depositToken,
      },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: vault.chainId,
        spenderAddress: vault.contractAddress,
        tokens: selectVaultTokensToRefresh(state, vault),
        clearInput: true,
      },
    });
  });
};
export const v3Withdraw = (vault: VaultCowcentrated, withdrawAmount: BigNumber, max: boolean) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const slippage = selectTransactSlippage(state);
    const contract = {
      address: vault.contractAddress as Address,
      abi: BeefyCowcentratedLiquidityVaultAbi,
    } as const;

    const outputs = selectTransactSelectedQuote(state).outputs;
    const minOutputs = slipAllBy(outputs, slippage);
    const minOutputsWei = minOutputs.map(output =>
      toWeiString(output.amount, output.token.decimals)
    );
    const sharesToWithdrawWei = toWeiString(withdrawAmount, 18);

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: address,
      call:
        max ?
          contractCall({
            ...contract,
            functionName: 'withdrawAll',
            args: [BigInt(minOutputsWei[0]), BigInt(minOutputsWei[1])],
          })
        : contractCall({
            ...contract,
            functionName: 'withdraw',
            args: [BigInt(sharesToWithdrawWei), BigInt(minOutputsWei[0]), BigInt(minOutputsWei[1])],
          }),
      additionalData: {
        spender: vault.contractAddress,
        amount: withdrawAmount,
        token: selectTokenByAddress(state, vault.chainId, vault.contractAddress),
      },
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
