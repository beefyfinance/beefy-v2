import { type ButtonHTMLAttributes, memo, type ReactNode, type Ref, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { walletModalBack } from '../../features/data/actions/wallet.ts';
import { useAppDispatch } from '../../features/data/store/hooks.ts';
import { Scrollable } from '../Scrollable/Scrollable.tsx';
import { useWalletDialogLabels } from './wallet-dialog-labels.ts';
import { ActionButton, TapTarget, textAction } from './wallet-step-styles.ts';

export type StepContentProps = {
  children: ReactNode;
  trailingText?: boolean;
  viewRef?: Ref<HTMLDivElement>;
};

export const StepContent = memo(function StepContent({
  children,
  trailingText,
  viewRef,
}: StepContentProps) {
  return (
    <Scrollable sizing="content" background="content.dark" viewRef={viewRef}>
      <StepColumn trailingText={trailingText}>{children}</StepColumn>
    </Scrollable>
  );
});

export type StepTitleProps = {
  children: ReactNode;
};

export const StepTitle = memo(function StepTitle({ children }: StepTitleProps) {
  const { titleId, headingRef } = useWalletDialogLabels();

  return (
    <Title id={titleId} ref={headingRef} tabIndex={-1}>
      {children}
    </Title>
  );
});

export type StepTextProps = {
  children: ReactNode;
  status?: boolean;
};

export const StepText = memo(function StepText({ children, status = false }: StepTextProps) {
  const { bodyId } = useWalletDialogLabels();

  return (
    <Text id={bodyId} role={status ? 'status' : undefined}>
      {children}
    </Text>
  );
});

export const UseDifferentWalletButton = memo(function UseDifferentWalletButton() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();

  const handleClick = useCallback(() => {
    dispatch(walletModalBack());
  }, [dispatch]);

  return (
    <ActionButton
      type="button"
      variant="filter"
      borderless={false}
      fullWidth={true}
      onClick={handleClick}
    >
      {t('WalletModal-UseDifferent')}
    </ActionButton>
  );
});

export type TextButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'>;

export const TextButton = memo(function TextButton({ children, ...rest }: TextButtonProps) {
  return (
    <TextButtonBase type="button" {...rest}>
      <TapTarget aria-hidden="true" />
      {children}
    </TextButtonBase>
  );
});

const TextButtonBase = styled('button', {
  base: {
    ...textAction,
    justifyContent: 'center',
    alignSelf: 'center',
    paddingBlock: '4px',
    paddingInline: '8px',
    borderRadius: '8px',
    '& svg': {
      width: '20px',
      height: '20px',
    },
  },
});

const Title = styled('h2', {
  base: {
    textStyle: 'h3',
    color: 'text.light',
    outline: 'none',
  },
});

const Text = styled('p', {
  base: {
    textStyle: 'body',
    color: 'text.middle',
    maxWidth: '34ch',
  },
});

const StepColumn = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '16px',
    padding: '8px 24px 24px',
    textAlign: 'center',
    sm: {
      paddingInline: '28px',
    },
  },
  variants: {
    trailingText: {
      true: {
        paddingBottom: '12px',
      },
    },
  },
});
