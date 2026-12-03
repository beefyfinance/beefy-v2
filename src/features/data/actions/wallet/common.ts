import { uniqBy } from 'lodash-es';
import {
  type Address,
  BaseError,
  type Client,
  encodeFunctionData,
  type Hash,
  type TransactionReceipt,
  type WalletClient,
} from 'viem';
import { getChainId, getTransaction, waitForTransactionReceipt } from 'viem/actions';
import { errorToString } from '../../../../helpers/format.ts';
import { getWalletConnectionApi } from '../../apis/instances.ts';
import { rpcClientManager } from '../../apis/rpc-contract/rpc-manager.ts';
import type { TxCall } from '../../apis/rpc-contract/viem-contract.ts';
import type { ChainEntity } from '../../entities/chain.ts';
import type { MinterEntity } from '../../entities/minter.ts';
import type { BoostPromoEntity } from '../../entities/promo.ts';
import type { TokenEntity } from '../../entities/token.ts';
import {
  isCowcentratedLikeVault,
  isCowcentratedVault,
  isErc4626Vault,
  isGovVault,
  isStandardVault,
  isVaultWithReceipt,
  type VaultEntity,
} from '../../entities/vault.ts';
import { StepContent } from '../../reducers/wallet/stepper-types.ts';
import {
  isZapAdditionalData,
  type TrxError,
  type TxAdditionalData,
} from '../../reducers/wallet/wallet-action-types.ts';
import {
  selectChainNativeToken,
  selectGovVaultEarnedTokens,
  selectTokenByAddress,
  selectTokenByIdOrUndefined,
} from '../../selectors/tokens.ts';
import type { BeefyDispatchFn, BeefyState, BeefyThunk } from '../../store/types.ts';
import { isDefined } from '../../utils/array-utils.ts';
import { sleep } from '../../utils/async-utils.ts';
import { FriendlyError } from '../../utils/error-utils.ts';
import { getGasLimit, getGasPriceOptions } from '../../utils/gas-utils.ts';
import { migratorUpdate } from '../migrator.ts';
import { reloadReserves } from '../minters.ts';
import { transactClearInput } from '../transact.ts';
import { stepperSetStepContent, stepperUpdate } from './stepper.ts';
import { reloadBalanceAndAllowanceAndGovRewardsAndBoostData } from '../tokens.ts';
import { fetchUserMerklRewardsAction } from '../user-rewards/merkl-user-rewards.ts';
import {
  createWalletActionErrorAction,
  createWalletActionPendingAction,
  createWalletActionResetAction,
  createWalletActionSuccessAction,
} from './wallet-action.ts';

type TxRefreshOnSuccess = {
  walletAddress: string;
  chainId: ChainEntity['id'];
  spenderAddress: string;
  tokens: TokenEntity[];
  govVaultId?: VaultEntity['id'];
  boostId?: BoostPromoEntity['id'];
  minterId?: MinterEntity['id'];
  vaultId?: VaultEntity['id'];
  migrationId?: string;
  rewards?: boolean;
  clearInput?: boolean;
};
type TxContext = {
  additionalData?: TxAdditionalData;
  refreshOnSuccess?: TxRefreshOnSuccess;
};

/**
 * Called before building a transaction
 */
export function txStart(dispatch: BeefyDispatchFn) {
  dispatch(createWalletActionResetAction());
  // should already be set by Stepper
  // dispatch(stepperSetStepContent({ stepContent: StepContent.StartTx }));
}

/**
 * Must call just before calling .send() on a transaction
 */
export function txWallet(dispatch: BeefyDispatchFn) {
  dispatch(stepperSetStepContent({ stepContent: StepContent.WalletTx }));
}

/**
 * Called when .send() succeeds / tx is submitted to RPC
 */
function txSubmitted(dispatch: BeefyDispatchFn, context: TxContext, hash: Hash) {
  const { additionalData } = context;
  dispatch(createWalletActionPendingAction(hash, additionalData));
  dispatch(stepperSetStepContent({ stepContent: StepContent.WaitingTx }));
}

/**
 * Called when tx is successfully mined
 */
function txMined(dispatch: BeefyDispatchFn, context: TxContext, receipt: TransactionReceipt) {
  const { additionalData, refreshOnSuccess } = context;

  dispatch(createWalletActionSuccessAction(receipt, additionalData));
  dispatch(stepperUpdate());

  // fetch new balance and allowance of native token (gas spent) and allowance token
  if (refreshOnSuccess) {
    const {
      walletAddress,
      chainId,
      govVaultId,
      boostId,
      spenderAddress,
      tokens,
      minterId,
      vaultId,
      migrationId,
      clearInput,
      rewards,
    } = refreshOnSuccess;

    if (walletAddress) {
      dispatch(
        reloadBalanceAndAllowanceAndGovRewardsAndBoostData({
          walletAddress: walletAddress,
          chainId: chainId,
          govVaultId: govVaultId,
          boostId: boostId,
          spenderAddress: spenderAddress,
          tokens: tokens,
          vaultId: vaultId,
        })
      );
    }

    if (minterId) {
      dispatch(
        reloadReserves({
          chainId: chainId,
          minterId: minterId,
        })
      );
    }

    if (migrationId && vaultId && walletAddress) {
      dispatch(migratorUpdate({ vaultId, migrationId, walletAddress }));
    }

    if (clearInput) {
      dispatch(transactClearInput());
    }

    if (rewards && walletAddress && chainId) {
      // Wait 60s before checking rewards after tx success
      setTimeout(() => {
        dispatch(
          fetchUserMerklRewardsAction({
            walletAddress,
            reloadChainId: chainId,
          })
        );
      }, 60 * 1000);
    }
  }
}

/**
 * Called when tx fails
 */
function txError(
  dispatch: BeefyDispatchFn,
  context: TxContext,
  error: unknown,
  _txHash?: Hash,
  from?: string
) {
  const { additionalData } = context;
  const txError = getWalletErrorMessage(error);
  if (from) {
    console.error(from, txError, error);
  }
  dispatch(createWalletActionErrorAction(txError, additionalData));
  const isRecovery = isZapAdditionalData(additionalData) && additionalData.recovery === true;
  if (isRecovery) {
    console.debug('[Recovery] Redirecting tx failure to RecoveryTx instead of ErrorTx');
  }
  dispatch(
    stepperSetStepContent({
      stepContent: isRecovery ? StepContent.RecoveryTx : StepContent.ErrorTx,
    })
  );
}

export const resetWallet = () => {
  return captureWalletErrors(async dispatch => {
    dispatch(createWalletActionResetAction());
  });
};

function getWalletErrorMessage(error: unknown): TrxError {
  if (error instanceof Error) {
    if (error instanceof FriendlyError) {
      return {
        message: getWalletErrorMessage(error.getInnerError()).message,
        friendlyMessage: error.message,
      };
    } else if (error instanceof BaseError && error.shortMessage) {
      return { message: errorToString(error), friendlyMessage: error.shortMessage };
    }
  }

  return { message: errorToString(error) };
}

export function captureWalletErrors<T extends BeefyThunk>(func: T): BeefyThunk {
  return async (dispatch, getState, extraArgument) => {
    try {
      return await func(dispatch, getState, extraArgument);
    } catch (error) {
      txError(dispatch, {}, error, undefined, 'captureWalletErrors');
    }
  };
}

/**
 * Some wallets (e.g. Rabby) keep treating a mined tx as pending until their own tracker catches up,
 * and replay it when simulating the next tx, so a follow-up step can fail simulation if sent too early.
 */
export async function waitForWalletToSeeMined(
  walletClient: Client,
  chainId: number,
  hash: Hash,
  timeoutMs: number = 15_000
) {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const poll = async () => {
    while (!timedOut) {
      if ((await getChainId(walletClient)) !== chainId) {
        return;
      }
      const tx = await getTransaction(walletClient, { hash });
      if (tx.blockNumber !== null) {
        return;
      }
      await sleep(1_000);
    }
  };

  const timeout = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve();
    }, timeoutMs);
  });

  try {
    await Promise.race([poll(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export type TxFailure =
  | { stage: 'send'; error: unknown }
  | { stage: 'receipt'; hash: Hash; error: unknown }
  | { stage: 'reverted'; hash: Hash; receipt: TransactionReceipt };

export type TxHooks = {
  onSent?: (hash: Hash) => void;
  onMined?: (receipt: TransactionReceipt) => void;
  onError?: (failure: TxFailure) => void;
};

type SendTransactionParams = {
  dispatch: BeefyDispatchFn;
  chain: ChainEntity;
  account: string;
  call: TxCall;
  additionalData: TxAdditionalData;
  refreshOnSuccess?: TxRefreshOnSuccess;
  hooks?: TxHooks;
};

/** resolves once the tx is mined or has failed; each hook runs after the app's own handling */
export async function sendTransaction(params: SendTransactionParams): Promise<void> {
  const { dispatch, additionalData, refreshOnSuccess } = params;
  const context: TxContext = { additionalData, refreshOnSuccess };
  try {
    await runTransaction(params, context);
  } catch (error) {
    txError(dispatch, context, error, undefined, 'sendTransaction');
  }
}

async function runTransaction(
  { dispatch, chain, account, call, hooks = {} }: SendTransactionParams,
  context: TxContext
): Promise<void> {
  const from = account as Address;
  const publicClient = rpcClientManager.getBatchClient(chain.id);
  const fail = (failure: TxFailure) => {
    txError(
      dispatch,
      context,
      failure.stage === 'reverted' ? 'Transaction failed.' : failure.error,
      failure.stage === 'send' ? undefined : failure.hash,
      `sendTransaction::${failure.stage}`
    );
    runHook('onError', () => hooks.onError?.(failure));
  };

  let walletClient: WalletClient;
  let hash: Hash;
  try {
    const walletApi = await getWalletConnectionApi();
    walletClient = await walletApi.getConnectedViemClient();
    const gasOptions = await getTxGasOptions(chain, from, call);
    console.debug('sendTransaction', { call, gasOptions });
    txWallet(dispatch);
    hash = await walletClient.writeContract({
      ...call,
      ...gasOptions,
      account: from,
      chain: publicClient.chain,
    });
  } catch (error) {
    fail({ stage: 'send', error });
    return;
  }
  txSubmitted(dispatch, context, hash);
  runHook('onSent', () => hooks.onSent?.(hash));

  let receipt: TransactionReceipt;
  try {
    receipt = await waitForTransactionReceipt(publicClient, { hash });
  } catch (error) {
    fail({ stage: 'receipt', hash, error });
    return;
  }
  if (receipt.status !== 'success') {
    fail({ stage: 'reverted', hash, receipt });
    return;
  }

  await waitForWalletToSeeMined(walletClient, chain.networkChainId, hash).catch(() => undefined);
  txMined(dispatch, context, receipt);
  runHook('onMined', () => hooks.onMined?.(receipt));
}

function runHook(name: keyof TxHooks, hook: () => void) {
  try {
    hook();
  } catch (error) {
    console.error(`sendTransaction::${name}`, error);
  }
}

async function getTxGasOptions(chain: ChainEntity, account: Address, call: TxCall) {
  const gasPrices = await getGasPriceOptions(chain);
  const gas = await getGasLimit(chain, call.address, encodeFunctionData(call), {
    ...gasPrices,
    account,
    value: call.value,
  });
  return { ...gasPrices, gas };
}

export function selectVaultTokensToRefresh(state: BeefyState, vault: VaultEntity) {
  const tokens: TokenEntity[] = [];

  // token0/1 for CLM-like
  if (isCowcentratedLikeVault(vault)) {
    vault.depositTokenAddresses.forEach(tokenAddress => {
      tokens.push(selectTokenByAddress(state, vault.chainId, tokenAddress));
    });
  }

  // depositTokenAddress for CLM is the pool address not an ERC20 therefore we just updated token0/1
  if (!isCowcentratedVault(vault)) {
    tokens.push(selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress));
  }

  // receipt token
  if (isVaultWithReceipt(vault)) {
    tokens.push(selectTokenByAddress(state, vault.chainId, vault.receiptTokenAddress));
  }

  // related tokens
  if (isStandardVault(vault) || isErc4626Vault(vault)) {
    // assets from LP that may have been split
    vault.assetIds
      .map(assetId => selectTokenByIdOrUndefined(state, vault.chainId, assetId))
      .filter(isDefined)
      .forEach(token => tokens.push(token));
  } else if (isGovVault(vault)) {
    // any earned token user may have claimed
    selectGovVaultEarnedTokens(state, vault.chainId, vault.id).forEach(token => tokens.push(token));
  }

  // and native token because we spent gas
  tokens.push(selectChainNativeToken(state, vault.chainId));

  return uniqBy(tokens, 'id');
}
