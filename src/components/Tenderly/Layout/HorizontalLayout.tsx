import { type CssStyles, css } from '@repo/styles/css';
import { memo, type ReactNode } from 'react';
import { styles } from './styles.ts';

export type HorizontalLayoutProps = {
  css?: CssStyles;
  gap?: number;
  children: ReactNode;
};

export const HorizontalLayout = memo(function HorizontalLayout({
  css: cssProp,
  gap,
  children,
}: HorizontalLayoutProps) {
  return (
    <div className={css(styles.horizontal, cssProp)} style={{ gap: `${gap}px` }}>
      {children}
    </div>
  );
});
