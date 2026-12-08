import { type CssStyles, css } from '@repo/styles/css';
import type { ReactNode } from 'react';
import { forwardRef, memo } from 'react';
import { legacyMakeStyles } from '../../../../helpers/mui.ts';
import { DivWithTooltip, type DivWithTooltipProps } from '../../../Tooltip/DivWithTooltip.tsx';
import { styles } from './styles.ts';

const useStyles = legacyMakeStyles(styles);

export type VaultTagProps = {
  css?: CssStyles;
  icon?: ReactNode;
  text: ReactNode;
  order?: 'icon-text' | 'text-icon';
};

export const VaultTag = memo(
  forwardRef<HTMLDivElement, VaultTagProps>(function VaultTag(
    { icon, text, css: cssProp, order = 'icon-text' },
    ref
  ) {
    const classes = useStyles();
    return (
      <div
        className={css(styles.vaultTag, cssProp, order === 'text-icon' && styles.inverted)}
        ref={ref}
      >
        {icon ?
          <div className={classes.vaultTagIcon}>{icon}</div>
        : null}
        {text ?
          <div className={classes.vaultTagText}>{text}</div>
        : null}
      </div>
    );
  })
);

export type VaultTagWithTooltipProps = VaultTagProps &
  Omit<DivWithTooltipProps, 'children' | 'className'>;

export const VaultTagWithTooltip = memo(
  forwardRef<HTMLDivElement, VaultTagWithTooltipProps>(function VaultTagWithTooltip(
    { icon, text, css: cssProp, order = 'icon-text', ...rest },
    ref
  ) {
    const classes = useStyles();

    return (
      <DivWithTooltip
        className={css(styles.vaultTag, cssProp, order === 'text-icon' && styles.inverted)}
        ref={ref}
        {...rest}
      >
        {icon ?
          <div className={classes.vaultTagIcon}>{icon}</div>
        : null}
        {text ?
          <div className={classes.vaultTagText}>{text}</div>
        : null}
      </DivWithTooltip>
    );
  })
);
