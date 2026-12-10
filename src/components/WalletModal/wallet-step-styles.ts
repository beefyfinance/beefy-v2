import { styled } from '#styles/jsx';
import { Button } from '../Button/Button.tsx';
import { buttonRecipe } from '../Button/styles.ts';

export const StepContent = styled(
  'div',
  {
    base: {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '16px',
      flex: '1 1 auto',
      minHeight: 0,
      overflowY: 'auto',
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
  },
  { defaultProps: { className: 'scrollbar' } }
);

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
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  textDecoration: 'none',
  _focusVisible: {
    outline: 'solid 2px',
    outlineColor: 'green.40',
    outlineOffset: '2px',
  },
  '& svg': {
    flexShrink: 0,
    width: '18px',
    height: '18px',
  },
} as const;

export const ActionButton = styled(Button, { base: actionStyles });

const ButtonAnchor = styled('a', buttonRecipe);

export const ActionAnchor = styled(ButtonAnchor, { base: actionStyles });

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
