import { css } from '#styles/css';
import { styled } from '#styles/jsx';
import ChevronRightIcon from '../../images/icons/mui/ChevronRight.svg?react';
import { Button } from '../Button/Button.tsx';
import { buttonRecipe } from '../Button/styles.ts';

export const focusRing = css.raw({
  outlineOffset: '2px',
  _focusVisible: {
    outline: 'solid 2px',
    outlineColor: 'green.40',
  },
});

export const textAction = css.raw({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  textStyle: 'body.md.medium',
  color: 'text.middle',
  textDecoration: 'none',
  cursor: 'pointer',
  _hover: {
    color: 'text.light',
  },
  ...focusRing,
});

export const StepHeading = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '8px',
  },
});

export const StepFooter = styled('div', {
  base: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px 8px',
    flexShrink: 0,
    padding: '16px 24px',
    borderTopWidth: '1px',
    borderTopStyle: 'solid',
    borderTopColor: 'background.content.light',
    textStyle: 'body.md',
    color: 'text.dark',
    backgroundColor: 'background.content.darkest',
  },
  variants: {
    spread: {
      true: {
        justifyContent: 'space-between',
        columnGap: '12px',
      },
    },
  },
});

export const Actions = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    width: '100%',
    marginTop: '8px',
  },
});

const actionStyles = {
  minHeight: '48px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  textDecoration: 'none',
  ...focusRing,
  '& svg': {
    flexShrink: 0,
    width: '18px',
    height: '18px',
  },
} as const;

export const ActionButton = styled(
  Button,
  { base: actionStyles },
  { defaultProps: { borderless: true } }
);

const ButtonAnchor = styled('a', buttonRecipe);

export const ActionAnchor = styled(
  ButtonAnchor,
  { base: actionStyles },
  { defaultProps: { borderless: true } }
);

export const Chevron = styled(ChevronRightIcon, {
  base: {
    flexShrink: 0,
    width: '20px',
    height: '20px',
    color: 'text.dark',
  },
});

export const TapTarget = styled('span', {
  base: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 'max(100%, 44px)',
    height: 'max(100%, 44px)',
    transform: 'translate(-50%, -50%)',
  },
});
