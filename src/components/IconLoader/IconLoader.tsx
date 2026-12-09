import { memo } from 'react';
import { type CssStyles, css } from '#styles/css';
import { defaultSize } from '../AssetsImage/config.ts';
import { styles } from './styles.ts';

export type IconLoaderProps = {
  size?: number;
  css?: CssStyles;
};

export const IconLoader = memo<IconLoaderProps>(function IconLoader({
  size = defaultSize,
  css: cssProp,
}) {
  return (
    <div
      className={css(styles.holder, cssProp)}
      style={size !== defaultSize ? { width: size, height: size } : undefined}
    />
  );
});
