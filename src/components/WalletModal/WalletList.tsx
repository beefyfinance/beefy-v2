import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { doDisconnectWallet, walletConnectTo } from '../../features/data/actions/wallet.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import {
  selectIsWalletConnected,
  selectSavedWalletId,
  selectWalletAddress,
  selectWalletOptions,
  selectWalletOptionsStatus,
} from '../../features/data/selectors/wallet.ts';
import { useAppDispatch, useAppSelector } from '../../features/data/store/hooks.ts';
import { Button } from '../Button/Button.tsx';
import { CircularProgress } from '../CircularProgress/CircularProgress.tsx';
import { Scrollable } from '../Scrollable/Scrollable.tsx';
import { WalletInstallLinks } from './WalletInstallLinks.tsx';

export const WalletList = memo(function WalletList() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const status = useAppSelector(selectWalletOptionsStatus);
  const options = useAppSelector(selectWalletOptions);
  const savedWalletId = useAppSelector(selectSavedWalletId);
  const canForget = useAppSelector(
    state => !!selectWalletAddress(state) && !selectIsWalletConnected(state)
  );

  const handleForget = useCallback(() => {
    dispatch(doDisconnectWallet());
  }, [dispatch]);

  const handleReload = useCallback(() => {
    window.location.reload();
  }, []);

  return (
    <>
      {status === 'loading' ? (
        <Centered role="progressbar" aria-label={t('Loading')}>
          <CircularProgress size={32} />
        </Centered>
      ) : status === 'failed' ? (
        <Centered>
          <Message>{t('WalletModal-LoadFailed')}</Message>
          <Button type="button" onClick={handleReload}>
            {t('WalletModal-Reload')}
          </Button>
        </Centered>
      ) : (
        <Scrollable sizing="content">
          <Options>
            {options.map(option => (
              <WalletListItem
                key={option.id}
                option={option}
                lastUsed={option.id === savedWalletId}
              />
            ))}
          </Options>
        </Scrollable>
      )}
      {canForget && (
        <Footer>
          <ForgetButton type="button" onClick={handleForget}>
            {t('WalletModal-Forget')}
          </ForgetButton>
        </Footer>
      )}
    </>
  );
});

type WalletListItemProps = {
  option: WalletOption;
  lastUsed: boolean;
};

const WalletListItem = memo(function WalletListItem({ option, lastUsed }: WalletListItemProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();

  const handleClick = useCallback(() => {
    dispatch(walletConnectTo({ walletId: option.id }));
  }, [dispatch, option.id]);

  return (
    <li>
      <OptionButton type="button" onClick={handleClick}>
        <img src={option.icon} alt="" width={32} height={32} />
        <OptionName>{option.name}</OptionName>
        {lastUsed && <Badge>{t('WalletModal-LastUsed')}</Badge>}
        {option.installed && <Badge>{t('WalletModal-Installed')}</Badge>}
      </OptionButton>
      <WalletInstallLinks option={option} />
    </li>
  );
});

const Centered = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '16px',
    padding: '32px 24px',
    textAlign: 'center',
    color: 'text.dark',
  },
});

const Message = styled('p', {
  base: {
    textStyle: 'body',
    color: 'text.middle',
  },
});

const Options = styled('ul', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    margin: 0,
    padding: '16px',
    listStyle: 'none',
    sm: {
      paddingInline: '24px',
    },
  },
});

const OptionButton = styled('button', {
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    width: '100%',
    padding: '12px',
    borderRadius: '8px',
    textStyle: 'body.medium',
    textAlign: 'left',
    color: 'text.light',
    backgroundColor: 'background.content.dark',
    cursor: 'pointer',
    _hover: {
      backgroundColor: 'background.content.light',
    },
    '& img': {
      flexShrink: 0,
      width: '32px',
      height: '32px',
      borderRadius: '8px',
    },
  },
});

const OptionName = styled('span', {
  base: {
    flex: '1 1 auto',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
});

const Badge = styled('span', {
  base: {
    flexShrink: 0,
    padding: '2px 8px',
    borderRadius: '4px',
    textStyle: 'body.sm',
    color: 'text.middle',
    backgroundColor: 'background.content',
  },
});

const Footer = styled('div', {
  base: {
    display: 'flex',
    justifyContent: 'center',
    flexShrink: 0,
    padding: '12px 16px 16px',
    borderTop: 'solid 1px',
    borderColor: 'background.content.dark',
  },
});

const ForgetButton = styled('button', {
  base: {
    textStyle: 'body.sm',
    color: 'text.dark',
    textDecoration: 'underline',
    cursor: 'pointer',
    _hover: {
      color: 'text.light',
    },
  },
});
