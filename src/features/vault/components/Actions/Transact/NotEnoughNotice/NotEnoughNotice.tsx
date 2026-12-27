import { memo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { type CssStyles, css } from '#styles/css';
import { AlertError } from '../../../../../../components/Alerts/Alerts.tsx';
import { ExternalLink } from '../../../../../../components/Links/ExternalLink.tsx';
import { BIG_ZERO } from '../../../../../../helpers/big-number.ts';
import { isCowcentratedDepositQuote } from '../../../../../data/apis/transact/transact-types.ts';
import type { ChainId } from '../../../../../data/entities/chain.ts';
import { StepContent } from '../../../../../data/reducers/wallet/stepper-types.ts';
import { selectChainById } from '../../../../../data/selectors/chains.ts';
import { selectStepperStepContent } from '../../../../../data/selectors/stepper.ts';
import {
  selectTransactDepositInputAmountExceedsBalance,
  selectTransactSelectedQuote,
  selectTransactWithdrawInputAmountExceedsBalance,
} from '../../../../../data/selectors/transact.ts';
import { selectIsWalletKnown } from '../../../../../data/selectors/wallet.ts';
import { useAppSelector } from '../../../../../data/store/hooks.ts';
import { getSolanaUsdcBridgeUrl } from './solana-usdc.ts';

export type NotEnoughProps = {
  mode: 'deposit' | 'withdraw';
  css?: CssStyles;
};
export const NotEnoughNotice = memo(function NotEnoughNotice({
  css: cssProp,
  mode,
}: NotEnoughProps) {
  const { t } = useTranslation();
  const isWalletKnown = useAppSelector(selectIsWalletKnown);
  const inputAmountExceedsBalance = useAppSelector(
    mode === 'deposit'
      ? selectTransactDepositInputAmountExceedsBalance
      : selectTransactWithdrawInputAmountExceedsBalance
  );
  const quote = useAppSelector(selectTransactSelectedQuote);
  const isInvalidCowcentratedDeposit =
    quote &&
    isCowcentratedDepositQuote(quote) &&
    quote.outputs.every(output => output.amount.lte(BIG_ZERO));
  const stepContent = useAppSelector(selectStepperStepContent);
  const isBridging =
    stepContent === StepContent.BridgingTx || stepContent === StepContent.SuccessTx;

  if (!inputAmountExceedsBalance || !isWalletKnown || isInvalidCowcentratedDeposit || isBridging) {
    return null;
  }

  const bridgeUrl = mode === 'deposit' ? getSolanaUsdcBridgeUrl(quote.option) : undefined;
  return (
    <AlertError css={cssProp}>
      <p>{t('Transact-Notice-NotEnough')}</p>
      {bridgeUrl && <BridgeNotice chainId={quote.option.chainId} url={bridgeUrl} />}
    </AlertError>
  );
});

function BridgeNotice({ chainId, url }: { chainId: ChainId; url: string }) {
  const { t } = useTranslation();
  const chain = useAppSelector(state => selectChainById(state, chainId));
  return (
    <p>
      <Trans
        t={t}
        i18nKey="Transact-Notice-BridgeSolanaUsdc"
        values={{ chain: chain.name }}
        components={{
          bridge: (
            <ExternalLink
              href={url}
              referrerPolicy="no-referrer"
              className={css({ textDecoration: 'underline' })}
            />
          ),
        }}
      />
    </p>
  );
}
