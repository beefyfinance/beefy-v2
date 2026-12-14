import { memo, type ReactNode } from 'react';
import { styled } from '#styles/jsx';
import { CircularProgress } from '../CircularProgress/CircularProgress.tsx';
import { StepText, StepTitle } from './WalletStepLayout.tsx';
import { StepHeading } from './wallet-step-styles.ts';

export type WalletStateIcon = 'waiting' | 'plain' | 'error' | 'warning' | 'expired';

export type WalletStateBodyProps = {
  icon: string;
  state: WalletStateIcon;
  title: string;
  body?: string;
  status?: boolean;
  children?: ReactNode;
};

export const WalletStateBody = memo(function WalletStateBody({
  icon,
  state,
  title,
  body,
  status = false,
  children,
}: WalletStateBodyProps) {
  return (
    <>
      {state === 'waiting' ? (
        <Ring>
          <RingSpinner size={88} thickness={1.8} />
          <WaitingIcon src={icon} alt="" width={56} height={56} />
        </Ring>
      ) : (
        <IconHolder>
          <StateIcon src={icon} alt="" width={64} height={64} />
          {state !== 'plain' && <StateBadge state={state} />}
        </IconHolder>
      )}
      <StepHeading>
        <StepTitle>{title}</StepTitle>
        {body && <StepText status={status}>{body}</StepText>}
      </StepHeading>
      {children}
    </>
  );
});

type StateBadgeProps = {
  state: 'error' | 'warning' | 'expired';
};

const StateBadge = memo(function StateBadge({ state }: StateBadgeProps) {
  return (
    <Badge tone={state === 'error' ? 'error' : 'warning'} aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      >
        {state === 'expired' ? <path d="M12 7v5l3 2" /> : <path d="M12 6v8M12 18v.01" />}
      </svg>
    </Badge>
  );
});

const IconHolder = styled('div', {
  base: {
    position: 'relative',
    flexShrink: 0,
    padding: '6px',
    marginTop: '2px',
  },
});

const StateIcon = styled('img', {
  base: {
    width: '64px',
    height: '64px',
    objectFit: 'contain',
    borderRadius: '18px',
  },
});

const Badge = styled('span', {
  base: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '28px',
    height: '28px',
    borderRadius: '50%',
    borderWidth: '3px',
    borderStyle: 'solid',
    borderColor: 'background.content.dark',
    '& svg': {
      width: '14px',
      height: '14px',
    },
  },
  variants: {
    tone: {
      error: {
        color: 'text.light',
        backgroundColor: 'indicators.error',
      },
      warning: {
        color: 'text.black',
        backgroundColor: 'indicators.warning',
      },
    },
  },
});

const Ring = styled('div', {
  base: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: '88px',
    height: '88px',
    marginTop: '8px',
  },
});

const RingSpinner = styled(CircularProgress, {
  base: {
    gridArea: '1 / 1',
    color: 'green.40',
  },
});

const WaitingIcon = styled('img', {
  base: {
    gridArea: '1 / 1',
    width: '56px',
    height: '56px',
    objectFit: 'contain',
    borderRadius: '16px',
  },
});
