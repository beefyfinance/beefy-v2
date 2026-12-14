import {
  type KeyboardEvent,
  memo,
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
import { Card } from '../../features/vault/components/Card/Card.tsx';
import { CardIconButton } from '../../features/vault/components/Card/CardIconButton.tsx';
import BackArrowIcon from '../../images/back-arrow.svg?react';
import CloseIcon from '../../images/icons/mui/Close.svg?react';
import { WalletErrorStep } from './WalletErrorStep.tsx';
import { WalletList } from './WalletList.tsx';
import { WalletNetworkStep } from './WalletNetworkStep.tsx';
import { StepTitle } from './WalletStepLayout.tsx';
import { WalletAppLinkStep, WalletQrStep } from './WalletUriSteps.tsx';
import { WalletApproveStep, WalletLoadingStep, WalletPopupStep } from './WalletWaitSteps.tsx';
import { WalletDialogLabelsContext } from './wallet-dialog-labels.ts';
import { focusRing, TapTarget } from './wallet-step-styles.ts';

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
            <ListHeader onClose={handleClose} />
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
  onClose: () => void;
};

const ListHeader = memo(function ListHeader({ onClose }: ListHeaderProps) {
  const { t } = useTranslation();

  return (
    <Header>
      <StepTitle>{t('WalletModal-Title')}</StepTitle>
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
      <Header>
        {modal.step !== 'switch-chain-error' && (
          <BackButton type="button" aria-label={t('WalletModal-BackToList')} onClick={handleBack}>
            <TapTarget aria-hidden="true" />
            <BackIcon />
          </BackButton>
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

const Frame = styled(Card, {
  base: {
    minHeight: 0,
    maxHeight: 'min(85dvh, 640px)',
    overflow: 'hidden',
    borderBottomRadius: 0,
    backgroundColor: 'background.content.dark',
    sm: {
      width: '400px',
      maxHeight: 'min(calc(100dvh - 48px), 680px)', // the dialog's 24px padding, not the phone sheet's 85dvh
      borderBottomRadius: '12px',
    },
  },
});

const Header = styled('header', {
  base: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    flexShrink: 0,
    padding: '20px 24px 16px',
    marginBottom: '12px',
    borderBottomWidth: '2px',
    borderBottomStyle: 'solid',
    borderBottomColor: 'background.border',
  },
});

const WalletName = styled('span', {
  base: {
    flex: '1 1 auto',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    textStyle: 'body.medium',
    lineHeight: 'h3', // the list title's line height, so the header divider stays put
    color: 'text.middle',
  },
});

const HeaderButton = styled(CardIconButton, {
  base: {
    position: 'relative',
    flexShrink: 0,
    display: 'flex',
    borderRadius: '4px',
    ...focusRing,
    outlineOffset: '4px',
  },
});

const BackButton = styled('button', {
  base: {
    position: 'relative',
    flexShrink: 0,
    width: '24px',
    height: '24px',
    borderRadius: '50%',
    backgroundColor: 'background.button',
    color: 'text.light',
    ...focusRing,
    _hover: {
      backgroundColor: 'buttons.default.hover.background',
    },
  },
});

const BackIcon = styled(BackArrowIcon, {
  base: {
    width: '12px',
    height: '9px',
  },
});
