import { type CssStyles } from '@repo/styles/css';
import BigNumber from 'bignumber.js';
import { memo, useCallback } from 'react';
import { transactSetInputAmount } from '../../../../../data/actions/transact.ts';
import type { VaultEntity } from '../../../../../data/entities/vault.ts';
import { selectTokenPriceByAddress } from '../../../../../data/selectors/tokens.ts';
import {
  selectTransactInputIndexAmount,
  selectTransactIsActiveSelectionVaultSourceWithdraw,
  selectTransactVaultId,
  selectTransactWithdrawAvailableInShareToken,
  selectTransactWithdrawAvailableWithToken,
} from '../../../../../data/selectors/transact.ts';
import { useAppDispatch, useAppSelector } from '../../../../../data/store/hooks.ts';
import type { AmountInputProps } from '../AmountInput/AmountInput.tsx';
import { AmountInputWithSlider } from '../AmountInputWithSlider/AmountInputWithSlider.tsx';
import { useVaultSharesAmountInput } from '../hooks/useVaultSharesAmountInput.ts';
import { TokenSelectButton } from '../TokenSelectButton/TokenSelectButton.tsx';

export type WithdrawTokenAmountInputProps = {
  css?: CssStyles;
};

export const WithdrawTokenAmountInput = memo(function WithdrawTokenAmountInput({
  css: cssProp,
}: WithdrawTokenAmountInputProps) {
  const vaultId = useAppSelector(selectTransactVaultId);
  const isVaultSourceWithdraw = useAppSelector(selectTransactIsActiveSelectionVaultSourceWithdraw);
  if (vaultId && isVaultSourceWithdraw) {
    return <VaultSourceWithdrawTokenAmountInput vaultId={vaultId} css={cssProp} />;
  }
  return <StandardWithdrawTokenAmountInput css={cssProp} />;
});

const StandardWithdrawTokenAmountInput = memo(function StandardWithdrawTokenAmountInput({
  css: cssProp,
}: WithdrawTokenAmountInputProps) {
  const dispatch = useAppDispatch();
  const { token: depositToken, amount: userBalance } = useAppSelector(
    selectTransactWithdrawAvailableWithToken
  );
  const value = useAppSelector(state => selectTransactInputIndexAmount(state, 0));
  const price = useAppSelector(state =>
    selectTokenPriceByAddress(state, depositToken.chainId, depositToken.address)
  );

  const handleChange = useCallback<NonNullable<AmountInputProps['onChange']>>(
    (value, isMax) => {
      const amount = value.decimalPlaces(depositToken.decimals, BigNumber.ROUND_FLOOR);
      // typing the whole balance withdraws all, same as 100%
      const max = isMax || (!amount.isZero() && amount.eq(userBalance));
      dispatch(transactSetInputAmount({ index: 0, amount, max }));
    },
    [dispatch, depositToken.decimals, userBalance]
  );

  return (
    <AmountInputWithSlider
      css={cssProp}
      maxValue={userBalance}
      onChange={handleChange}
      value={value}
      price={price}
      tokenDecimals={depositToken.decimals}
      endAdornment={<TokenSelectButton index={0} />}
    />
  );
});

type VaultSourceProps = {
  vaultId: VaultEntity['id'];
  css?: CssStyles;
};

const VaultSourceWithdrawTokenAmountInput = memo(function VaultSourceWithdrawTokenAmountInput({
  vaultId,
  css: cssProp,
}: VaultSourceProps) {
  const shareBalance = useAppSelector(selectTransactWithdrawAvailableInShareToken);
  const depositBalance = useAppSelector(selectTransactWithdrawAvailableWithToken).amount;
  const { onChange, ...inputProps } = useVaultSharesAmountInput(0, vaultId, {
    shareBalance,
    depositBalance,
  });
  const handleChange = useCallback<NonNullable<AmountInputProps['onChange']>>(
    (value, isMax) => {
      const typed = value.decimalPlaces(inputProps.tokenDecimals, BigNumber.ROUND_FLOOR);
      onChange(value, isMax || (!typed.isZero() && typed.eq(depositBalance)));
    },
    [onChange, depositBalance, inputProps.tokenDecimals]
  );
  return (
    <AmountInputWithSlider
      css={cssProp}
      {...inputProps}
      onChange={handleChange}
      endAdornment={<TokenSelectButton index={0} />}
    />
  );
});
