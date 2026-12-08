import { type CssStyles } from '@repo/styles/css';
import { styled } from '@repo/styles/jsx';
import { memo, useCallback } from 'react';
import {
  ReloadSpinner,
  type ReloadSpinnerState,
} from '../../../../../../components/ReloadSpinner/ReloadSpinner.tsx';
import { transactFetchQuotes } from '../../../../../data/actions/transact.ts';
import { useAppDispatch } from '../../../../../data/store/hooks.ts';

export type QuoteTitleRefreshProps = {
  title: string;
  enableRefresh?: ReloadSpinnerState;
  autoRefresh?: boolean;
  autoRefreshSeconds?: number;
  onRefresh?: () => void;
  css?: CssStyles;
};
export const QuoteTitleRefresh = memo(function QuoteTitleRefresh({
  title,
  enableRefresh = false,
  autoRefresh = false,
  autoRefreshSeconds,
  onRefresh,
  css: cssProp,
}: QuoteTitleRefreshProps) {
  const dispatch = useAppDispatch();
  const handleRefresh = useCallback(() => {
    if (onRefresh) {
      onRefresh();
      return;
    }

    dispatch(transactFetchQuotes());
  }, [dispatch, onRefresh]);

  return (
    <Holder css={cssProp}>
      <Title>{title}</Title>
      <ReloadSpinner
        state={enableRefresh}
        autoRefresh={autoRefresh}
        autoRefreshSeconds={autoRefreshSeconds}
        onClick={handleRefresh}
      />
    </Holder>
  );
});

const Holder = styled('div', {
  base: {
    display: 'flex',
    gap: '16px',
    marginBottom: '8px',
  },
});

const Title = styled('div', {
  base: {
    textStyle: 'body',
    color: 'text.dark',
  },
});
