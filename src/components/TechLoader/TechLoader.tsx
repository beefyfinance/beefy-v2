import { type CssStyles, css } from '@repo/styles/css';
import { memo } from 'react';
import { legacyMakeStyles } from '../../helpers/mui.ts';
import loadingImage from '../../images/tech-loader.svg?inline';
import { PageLayout } from '../PageLayout/PageLayout.tsx';
import { styles } from './styles.ts';

const useStyles = legacyMakeStyles(styles);

export type TechLoaderProps = {
  css?: CssStyles;
  text?: string;
};

export const TechLoader = memo(function TechLoader({ text, css: cssProp }: TechLoaderProps) {
  const classes = useStyles();
  return (
    <div className={css(styles.loader, cssProp)}>
      <img alt="Loading..." src={loadingImage} width={718 / 2} height={718 / 2} />
      {text ?
        <div className={classes.text}>{text}</div>
      : null}
    </div>
  );
});

export const FullscreenTechLoader = memo(function FullscreenTechLoader({ text }: TechLoaderProps) {
  const classes = useStyles();
  return (
    <PageLayout
      content={
        <div className={classes.fullscreen}>
          <TechLoader text={text} />
        </div>
      }
    />
  );
});
