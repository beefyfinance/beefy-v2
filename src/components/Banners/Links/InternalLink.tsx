import { cx } from '@repo/styles/css';
import { memo } from 'react';
import { Link } from 'react-router';
import { baseClass } from './styles.ts';
import type { InternalLinkProps } from './types.ts';

export const InternalLink = memo<InternalLinkProps>(function InternalLink({
  to,
  children,
  className,
}) {
  return (
    <Link to={to} className={cx(baseClass, className)}>
      {children}
    </Link>
  );
});
