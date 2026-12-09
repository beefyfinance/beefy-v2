import BigNumber from 'bignumber.js';
import { uniqBy } from 'lodash-es';
import type { Address } from 'viem';
import { ERC20Abi } from '../../../../config/abi/ERC20Abi.ts';
import { bigNumberToBigInt, fromWei, toWei } from '../../../../helpers/big-number.ts';
import { contractCall } from '../../apis/rpc-contract/viem-contract.ts';
import type { TokenErc20 } from '../../entities/token.ts';
import { selectChainById } from '../../selectors/chains.ts';
import { selectChainNativeToken } from '../../selectors/tokens.ts';
import { selectWalletAddress } from '../../selectors/wallet.ts';
import { captureWalletErrors, sendTransaction, txStart } from './common.ts';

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
