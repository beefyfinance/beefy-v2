import { type CssStyles, css } from '@repo/styles/css';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { legacyMakeStyles } from '../../../../helpers/mui.ts';
import { styles } from './styles.ts';

const useStyles = legacyMakeStyles(styles);

export type IntroductionProps = {
  css?: CssStyles;
};

export const Introduction = memo(function Introduction({ css: cssProp }: IntroductionProps) {
  const classes = useStyles();
  const { t } = useTranslation();

  return (
    <div className={css(cssProp)}>
      <h1 className={classes.title}>{t('SignMessage-Title')}</h1>
      <div className={classes.text}>{t('SignMessage-Page-Intro')}</div>
      <div className={classes.disclaimer}>{t('SignMessage-Page-Disclaimer')}</div>
    </div>
  );
});
