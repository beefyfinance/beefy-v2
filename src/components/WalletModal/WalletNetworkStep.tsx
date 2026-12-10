import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { walletModalClose } from '../../features/data/actions/wallet.ts';
import type { WalletErrorKind } from '../../features/data/apis/wallet/connection-types.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { ChainEntity } from '../../features/data/entities/chain.ts';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import {
  selectChainByIdOrUndefined,
  selectChainByNetworkChainId,
} from '../../features/data/selectors/chains.ts';
import { useAppDispatch, useAppSelector } from '../../features/data/store/hooks.ts';
import ChevronRight from '../../images/icons/mui/ChevronRight.svg?react';
import { WalletMessage } from './WalletMessage.tsx';
import { WalletStateBody } from './WalletStateBody.tsx';
import { ActionButton, Actions, StepContent } from './wallet-step-styles.ts';
import { anyWalletKey } from './wallet-strings.ts';

export type WalletNetworkStepProps = {
  wallet: WalletRef;
  option: WalletOption | undefined;
  chainId: ChainEntity['id'];
  error: WalletErrorKind;
  detail: string | undefined;
};

export const WalletNetworkStep = memo(function WalletNetworkStep({
  wallet,
  option,
  chainId,
  error,
  detail,
}: WalletNetworkStepProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const anyWallet = option?.anyWallet;
  const unsupported = error === 'unsupported';
  const key = `WalletModal-Network-${unsupported ? 'unsupported' : 'failed'}`;
  const target = useAppSelector(
    state => selectChainByIdOrUndefined(state, chainId)?.name ?? chainId
  );
  const current = useAppSelector(state => {
    const { active } = state.user.wallet;
    return active ? selectChainByNetworkChainId(state, active.networkChainId)?.name : undefined;
  });
  const params = { wallet: wallet.name, network: target };

  const handleDone = useCallback(() => {
    dispatch(walletModalClose());
  }, [dispatch]);

  return (
    <StepContent>
      <WalletStateBody
        icon={wallet.icon}
        state={unsupported ? 'plain' : 'warning'}
        title={t(anyWalletKey(key, anyWallet), params)}
        body={t(anyWalletKey(`${key}-Body`, anyWallet), params)}
      >
        {unsupported && (
          <Networks>
            <NetworkBox>
              <NetworkLabel>
                {t(anyWalletKey('WalletModal-Network-Current', anyWallet), params)}
              </NetworkLabel>
              <NetworkName>{current ?? t('Network-Unsupported')}</NetworkName>
            </NetworkBox>
            <Arrow aria-hidden={true} />
            <NetworkBox target={true}>
              <NetworkLabel target={true}>{t('WalletModal-Network-Target')}</NetworkLabel>
              <NetworkName>{target}</NetworkName>
            </NetworkBox>
          </Networks>
        )}
        <WalletMessage detail={detail} open={!unsupported} />
      </WalletStateBody>
      <Actions>
        <ActionButton type="button" fullWidth={true} onClick={handleDone}>
          {t('WalletModal-Done')}
        </ActionButton>
      </Actions>
    </StepContent>
  );
});

const Networks = styled('div', {
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
  },
});

const NetworkBox = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    flex: '1 1 0',
    minWidth: 0,
    padding: '10px 12px',
    borderRadius: '8px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'background.border',
    backgroundColor: 'background.content',
    textAlign: 'left',
  },
  variants: {
    target: {
      true: {
        borderColor: 'green.40',
        backgroundColor: 'status.ready.background',
      },
    },
  },
});

const NetworkLabel = styled('span', {
  base: {
    textStyle: 'body.sm',
    color: 'text.dark',
  },
  variants: {
    target: {
      true: {
        color: 'status.ready.text',
      },
    },
  },
});

const NetworkName = styled('span', {
  base: {
    textStyle: 'body.medium',
    color: 'text.light',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
});

const Arrow = styled(ChevronRight, {
  base: {
    flexShrink: 0,
    width: '20px',
    height: '20px',
    color: 'text.dark',
  },
});
