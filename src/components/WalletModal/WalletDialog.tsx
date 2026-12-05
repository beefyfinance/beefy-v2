import {
  type KeyboardEvent,
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import {
  walletConnectTo,
  walletModalBack,
  walletModalClose,
} from '../../features/data/actions/wallet.ts';
import type { WalletErrorKind } from '../../features/data/apis/wallet/connection-types.ts';
import type { WalletGroupId } from '../../features/data/apis/wallet/definitions/groups.ts';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import { selectWalletModal, selectWalletOptions } from '../../features/data/selectors/wallet.ts';
import { useAppDispatch, useAppSelector } from '../../features/data/store/hooks.ts';
import BackArrowIcon from '../../images/back-arrow.svg?react';
import CloseIcon from '../../images/icons/mui/Close.svg?react';
import { Button } from '../Button/Button.tsx';
import { CircularProgress } from '../CircularProgress/CircularProgress.tsx';
import { WalletList } from './WalletList.tsx';
import { WalletAppLinkStep, WalletPreparingUriStep, WalletQrStep } from './WalletUriSteps.tsx';

export const WalletDialog = memo(function WalletDialog() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const modal = useAppSelector(selectWalletModal);
  const preparing = useAppSelector(state => {
    if (modal.step !== 'connecting') {
      return undefined;
    }
    const connect = selectWalletOptions(state).find(({ id }) => id === modal.wallet.id)?.connect;
    return connect === 'qr' || connect === 'app-link' ? connect : undefined;
  });
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<WalletGroupId>>(() => new Set());

  useEffect(() => {
    const opener = document.activeElement;
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each new step moves focus to its heading
  useEffect(() => {
    headingRef.current?.focus();
  }, [modal.step]);

  const handleClose = useCallback(() => {
    dispatch(walletModalClose());
  }, [dispatch]);

  const handleBack = useCallback(() => {
    dispatch(walletModalBack());
  }, [dispatch]);

  const handleToggleGroup = useCallback((id: WalletGroupId) => {
    setOpenGroups(open => {
      const next = new Set(open);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        handleClose();
      }
    },
    [handleClose]
  );

  if (modal.step === 'closed') {
    return null;
  }

  return (
    <Frame role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={handleKeyDown}>
      <Header>
        {modal.step !== 'list' && (
          <HeaderButton type="button" aria-label={t('Back')} onClick={handleBack}>
            <BackArrowIcon />
          </HeaderButton>
        )}
        <Title id={titleId} ref={modal.step === 'list' ? headingRef : undefined} tabIndex={-1}>
          {t('WalletModal-Title')}
        </Title>
        <HeaderButton type="button" aria-label={t('WalletModal-Close')} onClick={handleClose}>
          <CloseIcon />
        </HeaderButton>
      </Header>
      <div aria-live="polite">
        {modal.step === 'list' ? (
          modal.rejected && (
            <RejectedNote>
              {t('WalletModal-Rejected', { wallet: modal.rejected.name })}
            </RejectedNote>
          )
        ) : (
          <Stage
            key={modal.step}
            headingRef={headingRef}
            wallet={modal.wallet}
            heading={
              modal.step === 'loading'
                ? t('WalletModal-Loading', { wallet: modal.wallet.name })
                : modal.step === 'qr'
                  ? t('WalletModal-Scan', { wallet: modal.wallet.name })
                  : modal.step === 'error' || modal.step === 'switch-chain-error'
                    ? t(`WalletModal-Error-${modal.error}`, { wallet: modal.wallet.name })
                    : preparing === 'qr'
                      ? t('WalletModal-PreparingQr')
                      : preparing === 'app-link'
                        ? t('WalletModal-PreparingLink')
                        : t('WalletModal-Connecting', { wallet: modal.wallet.name })
            }
            detail={'detail' in modal ? modal.detail : undefined}
          />
        )}
      </div>
      {modal.step === 'list' ? (
        <WalletList openGroups={openGroups} onToggleGroup={handleToggleGroup} />
      ) : modal.step === 'error' || modal.step === 'switch-chain-error' ? (
        <ErrorActions
          retryWalletId={modal.step === 'error' ? modal.wallet.id : undefined}
          error={modal.error}
        />
      ) : modal.step === 'qr' ? (
        <WalletQrStep wallet={modal.wallet} uri={modal.uri} webLink={modal.webLink} />
      ) : modal.step === 'app-link' ? (
        <WalletAppLinkStep wallet={modal.wallet} uri={modal.uri} link={modal.link} />
      ) : preparing ? (
        <WalletPreparingUriStep />
      ) : (
        <Progress aria-hidden={true}>
          <CircularProgress size={32} />
        </Progress>
      )}
    </Frame>
  );
});

type StageProps = {
  headingRef: RefObject<HTMLHeadingElement>;
  wallet: WalletRef;
  heading: string;
  detail: string | undefined;
};

const Stage = memo(function Stage({ headingRef, wallet, heading, detail }: StageProps) {
  return (
    <StageLayout>
      <img src={wallet.icon} alt="" width={48} height={48} />
      <StageHeading ref={headingRef} tabIndex={-1}>
        {heading}
      </StageHeading>
      {detail && <StageDetail>{detail}</StageDetail>}
    </StageLayout>
  );
});

type ErrorActionsProps = {
  retryWalletId: string | undefined;
  error: WalletErrorKind;
};

const ErrorActions = memo(function ErrorActions({ retryWalletId, error }: ErrorActionsProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();

  const handleRetry = useCallback(() => {
    if (retryWalletId) {
      dispatch(walletConnectTo({ walletId: retryWalletId }));
    }
  }, [dispatch, retryWalletId]);

  const handleReload = useCallback(() => {
    window.location.reload();
  }, []);

  if (!retryWalletId && error !== 'load-failed') {
    return null;
  }

  return (
    <Actions>
      {retryWalletId && (
        <Button type="button" variant="cta" onClick={handleRetry}>
          {t('WalletModal-Retry')}
        </Button>
      )}
      {error === 'load-failed' && (
        <Button type="button" onClick={handleReload}>
          {t('WalletModal-Reload')}
        </Button>
      )}
    </Actions>
  );
});

const Frame = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    minHeight: 0,
    maxHeight: 'min(85dvh, 640px)',
    overflow: 'hidden',
    backgroundColor: 'background.content',
    borderTopRadius: '12px',
    outline: 'none',
    sm: {
      width: '400px',
      borderRadius: '12px',
    },
  },
});

const Header = styled('div', {
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexShrink: 0,
    padding: '16px',
    backgroundColor: 'background.content.dark',
    sm: {
      paddingInline: '24px',
    },
  },
});

const Title = styled('h2', {
  base: {
    textStyle: 'h3',
    color: 'text.light',
    marginRight: 'auto',
    outline: 'none',
  },
});

const HeaderButton = styled('button', {
  base: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    width: '24px',
    height: '24px',
    padding: 0,
    color: 'text.dark',
    cursor: 'pointer',
    _hover: {
      color: 'text.light',
    },
    '& svg': {
      width: '20px',
      height: '20px',
    },
  },
});

const RejectedNote = styled('p', {
  base: {
    margin: '16px 16px 0',
    padding: '8px 12px',
    borderRadius: '8px',
    textStyle: 'body.sm',
    color: 'text.warning',
    backgroundColor: 'background.content.dark',
    sm: {
      marginInline: '24px',
    },
  },
});

const StageLayout = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '12px',
    padding: '32px 24px 16px',
    textAlign: 'center',
  },
});

const StageHeading = styled('h3', {
  base: {
    textStyle: 'body.medium',
    color: 'text.light',
    outline: 'none',
  },
});

const StageDetail = styled('p', {
  base: {
    textStyle: 'body.sm',
    color: 'text.dark',
    overflowWrap: 'anywhere',
  },
});

const Progress = styled('div', {
  base: {
    display: 'flex',
    justifyContent: 'center',
    padding: '8px 24px 32px',
    color: 'text.dark',
  },
});

const Actions = styled('div', {
  base: {
    display: 'flex',
    justifyContent: 'center',
    gap: '12px',
    padding: '8px 24px 24px',
  },
});
