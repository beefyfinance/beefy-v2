import type { CssStyles } from '#styles/css';

export interface LinkButtonProps {
  href?: string;
  text?: string;
  type?: string;
  css?: CssStyles;
  hideIconOnMobile?: boolean;
}
