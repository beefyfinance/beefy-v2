import { memo } from 'react';
import type { CollapseProps } from './types.ts';

export const Collapse = memo(function Collapse({ in: inProp, children }: CollapseProps) {
  return inProp ? <>{children}</> : null;
});
