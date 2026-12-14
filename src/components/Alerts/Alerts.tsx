import { memo } from 'react';
import { css } from '#styles/css';
import ErrorOutline from '../../images/icons/mui/ErrorOutline.svg?react';
import InfoOutlined from '../../images/icons/mui/InfoOutlined.svg?react';
import ReportProblemOutlined from '../../images/icons/mui/ReportProblemOutlined.svg?react';
import { alertRecipe } from './styles.ts';
import type { AlertProps, AlertVariantProps } from './types.ts';

export const Alert = memo(function Alert({
  IconComponent,
  css: cssProp,
  children,
  variant,
  role,
}: AlertProps) {
  const classes = alertRecipe.raw({ variant });

  return (
    <div className={css(classes.alert, cssProp)} role={role}>
      <IconComponent className={css(classes.icon)} />
      <div className={css(classes.content)}>{children}</div>
    </div>
  );
});

export const AlertInfo = memo(function AlertInfo(props: AlertVariantProps) {
  return <Alert variant="info" IconComponent={InfoOutlined} {...props} />;
});

export const AlertWarning = memo(function AlertWarning(props: AlertVariantProps) {
  return <Alert variant="warning" IconComponent={ErrorOutline} {...props} />;
});

export const AlertError = memo(function AlertError(props: AlertVariantProps) {
  return <Alert variant="error" IconComponent={ReportProblemOutlined} {...props} />;
});
