import { type CssStyles, css } from '@repo/styles/css';
import { memo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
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
      <h1 className={classes.title}>{t('Bridge-Intro-Title')}</h1>
      <div className={classes.text}>
        <Trans
          i18nKey="Bridge-Intro-Text"
          t={t}
          components={{
            MaxiLink: <Link to={'/vault/bifi-vault'} className={classes.link} />,
          }}
        />
      </div>
    </div>
  );
});
