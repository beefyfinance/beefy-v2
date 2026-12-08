import { type CssStyles, css } from '@repo/styles/css';
import { type FC, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertError, AlertInfo, AlertWarning } from '../Alerts/Alerts.tsx';
import type { AlertProps } from '../Alerts/types.ts';
import { styles } from './styles.ts';

export type NoGraphDataReason = 'error' | 'error-retry' | 'wait-collect';

export type NoGraphDataProps = {
  css?: CssStyles;
  reason: NoGraphDataReason;
};

const ReasonToAlertComponent = {
  error: AlertError,
  'error-retry': AlertWarning,
  'wait-collect': AlertInfo,
} as const satisfies Record<NoGraphDataReason, FC<Omit<AlertProps, 'IconComponent'>>>;

export const GraphNoData = memo(function GraphNoData({ css: cssProp, reason }: NoGraphDataProps) {
  const { t } = useTranslation();
  const AlertComponent = ReasonToAlertComponent[reason];

  return (
    <div className={css(styles.container, cssProp)}>
      <AlertComponent>{t(`Graph-No-Data-${reason}`)}</AlertComponent>
    </div>
  );
});
