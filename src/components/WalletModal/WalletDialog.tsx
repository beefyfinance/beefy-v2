import {
  type KeyboardEvent,
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { walletModalBack, walletModalClose } from '../../features/data/actions/wallet.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { WalletState } from '../../features/data/reducers/wallet/wallet-types.ts';
import { selectWalletModal, selectWalletOptionById } from '../../features/data/selectors/wallet.ts';
import { useAppDispatch, useAppSelector } from '../../features/data/store/hooks.ts';
import BackArrowIcon from '../../images/back-arrow.svg?react';
import CloseIcon from '../../images/icons/mui/Close.svg?react';
import { WalletErrorStep } from './WalletErrorStep.tsx';
import { WalletList } from './WalletList.tsx';
import { WalletNetworkStep } from './WalletNetworkStep.tsx';
import { WalletAppLinkStep, WalletQrStep } from './WalletUriSteps.tsx';
import { WalletApproveStep, WalletLoadingStep, WalletPopupStep } from './WalletWaitSteps.tsx';
import { WalletDialogLabelsContext } from './wallet-dialog-labels.ts';
import { TapTarget } from './wallet-step-styles.ts';

type OpenModal = Exclude<WalletState['modal'], { step: 'closed' }>;
type StepModal = Exclude<OpenModal, { step: 'list' }>;

export const WalletDialog = memo(function WalletDialog() {
  const dispatch = useAppDispatch();
  const modal = useAppSelector(selectWalletModal);
  const titleId = useId();
  const bodyId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const labels = useMemo(() => ({ titleId, bodyId, headingRef }), [titleId, bodyId]);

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

  const handleOpenMore = useCallback(() => {
    setMoreOpen(true);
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

  const alert =
    modal.step === 'error' ||
    (modal.step === 'switch-chain-error' && modal.error !== 'unsupported');

  return (
    <WalletDialogLabelsContext.Provider value={labels}>
      <Frame
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={alert ? bodyId : undefined}
        onKeyDown={handleKeyDown}
      >
        {modal.step === 'list' ? (
          <>
            <ListHeader titleId={titleId} headingRef={headingRef} onClose={handleClose} />
            <WalletList rejected={modal.rejected} moreOpen={moreOpen} onOpenMore={handleOpenMore} />
          </>
        ) : (
          <WalletStep modal={modal} onClose={handleClose} />
        )}
      </Frame>
    </WalletDialogLabelsContext.Provider>
  );
});

type ListHeaderProps = {
  titleId: string;
  headingRef: RefObject<HTMLHeadingElement>;
  onClose: () => void;
};

const ListHeader = memo(function ListHeader({ titleId, headingRef, onClose }: ListHeaderProps) {
  const { t } = useTranslation();

  return (
    <Header data-drag-handle="">
      <Title id={titleId} ref={headingRef} tabIndex={-1}>
        {t('WalletModal-Title')}
      </Title>
      <HeaderButton type="button" aria-label={t('WalletModal-Close')} onClick={onClose}>
        <TapTarget aria-hidden="true" />
        <CloseIcon />
      </HeaderButton>
    </Header>
  );
});

type WalletStepProps = {
  modal: StepModal;
  onClose: () => void;
};

const WalletStep = memo(function WalletStep({ modal, onClose }: WalletStepProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const option = useAppSelector(state => selectWalletOptionById(state, modal.wallet.id));
  const connect = option?.connect;
  const scanning =
    connect === 'qr' && !option?.anyWallet && (modal.step === 'qr' || modal.step === 'connecting');

  const handleBack = useCallback(() => {
    dispatch(walletModalBack());
  }, [dispatch]);

  return (
    <>
      <Header data-drag-handle="">
        {modal.step !== 'switch-chain-error' && (
          <HeaderButton type="button" aria-label={t('WalletModal-BackToList')} onClick={handleBack}>
            <TapTarget aria-hidden="true" />
            <BackArrowIcon />
          </HeaderButton>
        )}
        <WalletName>
          {scanning ? `${modal.wallet.name} · WalletConnect` : modal.wallet.name}
        </WalletName>
        <HeaderButton type="button" aria-label={t('WalletModal-Close')} onClick={onClose}>
          <TapTarget aria-hidden="true" />
          <CloseIcon />
        </HeaderButton>
      </Header>
      <StepBody modal={modal} option={option} />
    </>
  );
});

type StepBodyProps = {
  modal: StepModal;
  option: WalletOption | undefined;
};

const StepBody = memo(function StepBody({ modal, option }: StepBodyProps) {
  switch (modal.step) {
    case 'loading':
      return <WalletLoadingStep wallet={modal.wallet} />;
    case 'connecting':
      switch (option?.connect) {
        case 'qr':
          return (
            <WalletQrStep
              wallet={modal.wallet}
              option={option}
              uri={undefined}
              webLink={undefined}
            />
          );
        case 'app-link':
          return (
            <WalletAppLinkStep
              wallet={modal.wallet}
              option={option}
              uri={undefined}
              link={undefined}
            />
          );
        case 'popup':
          return <WalletPopupStep wallet={modal.wallet} />;
        default:
          return <WalletApproveStep wallet={modal.wallet} />;
      }
    case 'qr':
      return (
        <WalletQrStep
          wallet={modal.wallet}
          option={option}
          uri={modal.uri}
          webLink={modal.webLink}
        />
      );
    case 'app-link':
      return (
        <WalletAppLinkStep
          wallet={modal.wallet}
          option={option}
          uri={modal.uri}
          link={modal.link}
        />
      );
    case 'error':
      return (
        <WalletErrorStep
          wallet={modal.wallet}
          option={option}
          error={modal.error}
          detail={modal.detail}
        />
      );
    case 'switch-chain-error':
      return (
        <WalletNetworkStep
          wallet={modal.wallet}
          option={option}
          chainId={modal.chainId}
          error={modal.error}
          detail={modal.detail}
        />
      );
  }
});

const Frame = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    minHeight: 0,
    maxHeight: 'min(85dvh, 640px)',
    overflow: 'hidden',
    borderTopRadius: '12px',
    backgroundColor: 'background.content.dark',
    outline: 'none',
    sm: {
      width: '400px',
      borderRadius: '12px',
    },
  },
});

const Header = styled('header', {
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexShrink: 0,
    padding: '20px 24px 12px',
  },
});

const Title = styled('h2', {
  base: {
    flex: '1 1 auto',
    textStyle: 'h3',
    color: 'text.light',
    outline: 'none',
  },
});

const WalletName = styled('span', {
  base: {
    flex: '1 1 auto',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    textStyle: 'body',
    color: 'text.dark',
  },
});

const HeaderButton = styled('button', {
  base: {
    position: 'relative',
    display: 'flex',
    flexShrink: 0,
    width: '20px',
    height: '20px',
    padding: 0,
    color: 'text.dark',
    cursor: 'pointer',
    _hover: {
      color: 'text.light',
    },
    _focusVisible: {
      outline: 'solid 2px',
      outlineColor: 'green.40',
      outlineOffset: '4px',
      borderRadius: '4px',
    },
    '& svg': {
      width: '20px',
      height: '20px',
    },
  },
});
