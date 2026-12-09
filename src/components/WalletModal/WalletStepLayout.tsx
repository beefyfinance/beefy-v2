import { type ButtonHTMLAttributes, memo, type ReactNode, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { walletModalBack } from '../../features/data/actions/wallet.ts';
import { useAppDispatch } from '../../features/data/store/hooks.ts';
import { useWalletDialogLabels } from './wallet-dialog-labels.ts';
import { ActionButton, TapTarget } from './wallet-step-styles.ts';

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
    <ActionButton type="button" variant="filter" fullWidth={true} onClick={handleClick}>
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
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: '4px',
    paddingBlock: '4px',
    paddingInline: '8px',
    borderRadius: '8px',
    textStyle: 'body.md.medium',
    color: 'text.middle',
    cursor: 'pointer',
    _hover: {
      color: 'text.light',
    },
    _focusVisible: {
      outline: 'solid 2px',
      outlineColor: 'green.40',
      outlineOffset: '2px',
    },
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
    color: 'text.dark',
    maxWidth: '34ch',
  },
});
