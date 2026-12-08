import { type CssStyles, css } from '@repo/styles/css';
import { memo } from 'react';
import { ExternalLink } from '../../../../../../components/Links/ExternalLink.tsx';
import { styles } from './styles.ts';

export type DescriptionLinkProps = {
  href: string;
  label: string;
  css?: CssStyles;
};

export const DescriptionLink = memo(function DescriptionLink({
  href,
  label,
  css: cssProp,
}: DescriptionLinkProps) {
  return (
    <ExternalLink className={css(styles.link, cssProp)} href={href}>
      {label}
    </ExternalLink>
  );
});
