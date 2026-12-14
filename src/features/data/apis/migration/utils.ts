import type BigNumber from 'bignumber.js';
import { type Address, isAddressEqual, parseEventLogs, type TransactionReceipt } from 'viem';
import { ERC20Abi } from '../../../../config/abi/ERC20Abi.ts';
import { StratAbi } from '../../../../config/abi/StrategyAbi.ts';
import { fromWei } from '../../../../helpers/big-number.ts';
import { fetchAllowanceAction } from '../../actions/allowance.ts';
import { approve } from '../../actions/wallet/approval.ts';
import { captureWalletErrors } from '../../actions/wallet/common.ts';
import { migrateUnstake } from '../../actions/wallet/migrate.ts';
import { deposit } from '../../actions/wallet/standard.ts';
import { isTokenErc20 } from '../../entities/token.ts';
import type { Step } from '../../reducers/wallet/stepper-types.ts';
import { selectAllowanceByTokenAddress } from '../../selectors/allowances.ts';
import { selectTokenByAddress } from '../../selectors/tokens.ts';
import { selectVaultStrategyAddress } from '../../selectors/vaults.ts';
import { fetchContract } from '../rpc-contract/viem-contract.ts';
import type { BaseUserData, ExecuteFn, UpdateFn } from './migration-types.ts';
import type { BuildUnstakeCallFn, BuildUpdateOptions, FetchBalanceFn } from './utils-types.ts';

export function buildUpdate<TId extends string = string>(
  id: TId,
  fetchBalance: FetchBalanceFn,
  { useDepositTokenSymbol = false }: BuildUpdateOptions = {}
): UpdateFn<TId> {
  return async ({ vault, walletAddress, getState }) => {
    const state = getState();
    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const balance = await fetchBalance(vault, walletAddress, state);
    const fixedBalance = fromWei(balance, depositToken.decimals);
    return {
      migrationId: id,
      data: {
        balance: fixedBalance,
        symbol: useDepositTokenSymbol ? depositToken.symbol : undefined,
      },
    };
  };
}

const APPROVAL_HEADROOM = 2;

/** net amount of `token` the tx moved into `wallet`, in wei */
export function getReceivedAmount(
  logs: TransactionReceipt['logs'],
  token: Address,
  wallet: Address
): bigint {
  return parseEventLogs({ abi: ERC20Abi, logs, eventName: 'Transfer' })
    .filter(log => isAddressEqual(log.address, token))
    .reduce(
      (sum, { args: { from, to, value } }) =>
        sum +
        (isAddressEqual(to, wallet) ? value : 0n) -
        (isAddressEqual(from, wallet) ? value : 0n),
      0n
    );
}

export function buildExecute<
  TId extends string = string,
  TData extends BaseUserData = BaseUserData,
>(id: TId, buildUnstakeCall: BuildUnstakeCallFn<TId, TData>): ExecuteFn<TId, TData> {
  return async params => {
    const {
      vault,
      t,
      getState,
      dispatch,
      walletAddress,
      data: { balance },
    } = params;
    const steps: Step[] = [];
    const state = getState();
    const depositToken = selectTokenByAddress(state, vault.chainId, vault.depositTokenAddress);
    const strategy = fetchContract(
      selectVaultStrategyAddress(state, vault.id),
      StratAbi,
      vault.chainId
    );
    const [unstakeCall, paused] = await Promise.all([
      buildUnstakeCall(params),
      strategy.read.paused(),
    ]);
    // the deposit would revert after the unstake, leaving the tokens in the wallet
    if (paused) {
      throw new Error(t('Migration-Error-Paused'));
    }

    // the card's balance can be a minute old, so deposit what the unstake actually paid out;
    // onMined runs in the same tick as txMined, before the Stepper effect starts the next step
    let received: BigNumber | undefined;
    steps.push({
      step: 'migration',
      message: t('Vault-MigrationStart'),
      action: migrateUnstake(unstakeCall, vault, balance, id, receipt => {
        received = fromWei(
          getReceivedAmount(receipt.logs, depositToken.address as Address, walletAddress).toString(
            10
          ),
          depositToken.decimals
        );
      }),
      pending: false,
      extraInfo: { vaultId: vault.id },
    });

    if (isTokenErc20(depositToken)) {
      // allowance isn't loaded for this spender unless the deposit form fetched it
      await dispatch(
        fetchAllowanceAction({
          chainId: vault.chainId,
          spenderAddress: vault.contractAddress,
          tokens: [depositToken],
          walletAddress,
        })
      );
      const allowance = selectAllowanceByTokenAddress(
        getState(),
        depositToken.chainId,
        depositToken.address,
        vault.contractAddress
      );
      // the unstake can pay out more than the card's balance (interest, a deposit since),
      // so an allowance set to about the card's amount (a custom cap) gets approved again
      const needed = balance.times(APPROVAL_HEADROOM);
      if (allowance.lt(needed)) {
        steps.push({
          step: 'approve',
          message: t('Vault-ApproveMsg'),
          action: approve(depositToken, vault.contractAddress, needed),
          pending: false,
        });
      }
    }

    steps.push({
      step: 'deposit',
      message: t('Vault-TxnConfirm', { type: t('Deposit-noun') }),
      action: captureWalletErrors(async dispatch => {
        if (!received?.gt(0)) {
          throw new Error(t('Migration-Error-NothingReceived'));
        }
        await dispatch(deposit(vault, received, false));
      }),
      pending: false,
      extraInfo: { vaultId: vault.id },
    });

    return {
      migrationId: id,
      steps,
    };
  };
}
