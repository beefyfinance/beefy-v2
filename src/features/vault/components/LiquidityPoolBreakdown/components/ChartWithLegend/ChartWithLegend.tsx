import { memo } from 'react';
import { legacyMakeStyles } from '../../../../../../helpers/mui.ts';
import type { BreakdownMode, CalculatedBreakdownData } from '../../types.ts';
import { Chart } from '../Chart/Chart.tsx';
import { Legend } from '../Legend/Legend.tsx';
import { styles } from './styles.ts';

const useStyles = legacyMakeStyles(styles);

export type ChartWithLegendProps = {
  breakdown: CalculatedBreakdownData;
  tab: BreakdownMode;
};
export const ChartWithLegend = memo(function ChartWithLegend({
  breakdown,
  tab,
}: ChartWithLegendProps) {
  const classes = useStyles();

  const isUnderlying = tab === 'underlying';
  return (
    <div className={classes.holder}>
      <Chart assets={breakdown.assets} isUnderlying={isUnderlying} />
      <Legend assets={breakdown.assets} css={styles.legend} isUnderlying={isUnderlying} />
    </div>
  );
});
