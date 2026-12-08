import { type CssStyles, css } from '@repo/styles/css';
import { memo } from 'react';
import type { ChainEntity } from '../../features/data/entities/chain.ts';
import { getNetworkSrc } from '../../helpers/networkSrc.ts';

export type ChainIconProps = {
  chainId: ChainEntity['id'];
  css?: CssStyles;
  size?: number;
};

export const ChainIcon = memo(function ChainIcon({
  chainId,
  css: cssProp,
  size = 24,
}: ChainIconProps) {
  const src = getNetworkSrc(chainId);

  return src ?
      <img
        src={src}
        width={size}
        height={size}
        alt={chainId}
        className={css({ flexShrink: 0 }, cssProp)}
        style={{ width: `${size}px`, height: `${size}px` }}
      />
    : null;
});
