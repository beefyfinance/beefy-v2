import { type CssStyles, css } from '@repo/styles/css';
import { memo, type ReactNode } from 'react';
import { legacyMakeStyles } from '../../../../../../helpers/mui.ts';
import { styles } from './styles.ts';

const useStyles = legacyMakeStyles(styles);

interface MobileStatsProps {
  label: string;
  value: string | ReactNode;
  valueCss?: CssStyles;
}

export const MobileStat = memo(function MobileStat({ label, value, valueCss }: MobileStatsProps) {
  const classes = useStyles();
  return (
    <div className={classes.mobileStat}>
      <div>{label}</div> <span className={css(styles.value, valueCss)}>{value}</span>
    </div>
  );
});
