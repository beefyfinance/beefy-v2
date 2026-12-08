import { cx } from '@repo/styles/css';
import { memo } from 'react';
import { baseClass } from './styles.ts';
import type { ButtonLinkProps } from './types.ts';

export const ButtonLink = memo<ButtonLinkProps>(function ButtonLink({
  onClick,
  children,
  className,
}) {
  return (
    <span onClick={onClick} className={cx(baseClass, className)}>
      {children}
    </span>
  );
});
