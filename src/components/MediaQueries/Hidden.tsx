import { memo } from 'react';
import { useBreakpoint } from '../../hooks/useBreakpoint.ts';
import type { VisibleProps } from './types.ts';

export const Hidden = memo(function Hidden({
  children,
  else: elseChildren,
  ...rest
}: VisibleProps) {
  const shouldHide = useBreakpoint(rest);

  return shouldHide ? elseChildren || null : children;
});
