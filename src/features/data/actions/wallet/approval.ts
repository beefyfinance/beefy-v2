import type { TokenErc20 } from '../../entities/token.ts';
import BigNumber from 'bignumber.js';
import { captureWalletErrors, sendTransaction, txStart } from './common.ts';
import { selectWalletAddress } from '../../selectors/wallet.ts';
import { contractCall } from '../../apis/rpc-contract/viem-contract.ts';
import { ERC20Abi } from '../../../../config/abi/ERC20Abi.ts';
import { selectChainNativeToken } from '../../selectors/tokens.ts';
import { bigNumberToBigInt, fromWei, toWei } from '../../../../helpers/big-number.ts';
import { selectChainById } from '../../selectors/chains.ts';
import type { Address } from 'viem';
import { uniqBy } from 'lodash-es';

export const MIN_APPROVAL_AMOUNT = new BigNumber('8000000000000000000000000000'); // wei

export const approve = (token: TokenErc20, spenderAddress: string, amount: BigNumber) => {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const state = getState();
    const address = selectWalletAddress(state);
    if (!address) {
      return;
    }

    const native = selectChainNativeToken(state, token.chainId);

    const amountWei = toWei(amount, token.decimals);
    const approvalAmountWei = amountWei.gt(MIN_APPROVAL_AMOUNT) ? amountWei : MIN_APPROVAL_AMOUNT;

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, token.chainId),
      account: address,
      call: contractCall({
        address: token.address as Address,
        abi: ERC20Abi,
        functionName: 'approve',
        args: [spenderAddress as Address, bigNumberToBigInt(approvalAmountWei)],
      }),
      additionalData: {
        spender: spenderAddress,
        amount: fromWei(approvalAmountWei, token.decimals),
        token: token,
      },
      refreshOnSuccess: {
        walletAddress: address,
        chainId: token.chainId,
        spenderAddress,
        tokens: uniqBy([token, native], 'id'),
      },
    });
  });
};
