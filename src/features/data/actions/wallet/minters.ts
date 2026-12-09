import type BigNumber from 'bignumber.js';
import { uniqBy } from 'lodash-es';
import type { Address } from 'viem';
import { MinterAbi } from '../../../../config/abi/MinterAbi.ts';
import { toWei } from '../../../../helpers/big-number.ts';
import { convertAmountToRawNumber } from '../../../../helpers/format.ts';
import { contractCall } from '../../apis/rpc-contract/viem-contract.ts';
import type { ChainEntity } from '../../entities/chain.ts';
import type { MinterEntity } from '../../entities/minter.ts';
import { isTokenNative, type TokenEntity } from '../../entities/token.ts';
import { selectChainById } from '../../selectors/chains.ts';
import { selectChainNativeToken } from '../../selectors/tokens.ts';
import { selectWalletAddress } from '../../selectors/wallet.ts';
import { captureWalletErrors, sendTransaction, txStart } from './common.ts';

export const mintDeposit = (
  minter: MinterEntity,
  payToken: TokenEntity,
  mintedToken: TokenEntity,
  amount: BigNumber,
  max: boolean,
  _slippageTolerance: number = 0.01
) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const { minterAddress, chainId } = minter;
    const gasToken = selectChainNativeToken(state, chainId);
    const amountInWei = toWei(amount, payToken.decimals);
    const amountInWeiString = amountInWei.toString(10);
    const isNative = isTokenNative(payToken);
    const contract = { address: minterAddress as Address, abi: MinterAbi } as const;

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, chainId),
      account: address,
      call: isNative
        ? contractCall({
            ...contract,
            functionName: 'depositNative',
            value: BigInt(amountInWeiString),
          })
        : max
          ? contractCall({ ...contract, functionName: 'depositAll' })
          : contractCall({
              ...contract,
              functionName: 'deposit',
              args: [BigInt(amountInWeiString)],
            }),
      additionalData: {
        amount: amount,
        token: mintedToken,
      },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: chainId,
        spenderAddress: minterAddress,
        tokens: uniqBy([gasToken, payToken, mintedToken], 'id'),
        minterId: minter.id,
      },
    });
  });
};
export const burnWithdraw = (
  chainId: ChainEntity['id'],
  contractAddr: string,
  withdrawnToken: TokenEntity,
  burnedToken: TokenEntity,
  amount: BigNumber,
  _max: boolean,
  minterId: MinterEntity['id']
) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const gasToken = selectChainNativeToken(state, chainId);
    const rawAmount = convertAmountToRawNumber(amount, burnedToken.decimals);

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, chainId),
      account: address,
      call: contractCall({
        address: contractAddr as Address,
        abi: MinterAbi,
        functionName: 'withdraw',
        args: [BigInt(rawAmount)],
      }),
      additionalData: {
        amount: amount,
        token: burnedToken,
      },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: chainId,
        spenderAddress: contractAddr,
        tokens: uniqBy([gasToken, withdrawnToken, burnedToken], 'id'),
        minterId,
      },
    });
  });
};
