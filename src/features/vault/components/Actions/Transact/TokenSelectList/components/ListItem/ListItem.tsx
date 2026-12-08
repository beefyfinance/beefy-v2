import { type CssStyles, css, cx } from '@repo/styles/css';
import type BigNumber from 'bignumber.js';
import { memo, useCallback, useMemo } from 'react';
import { ListJoin } from '../../../../../../../../components/ListJoin.tsx';
import { TokensImage } from '../../../../../../../../components/TokenImage/TokenImage.tsx';
import {
  formatLargeUsd,
  formatTokenDisplayCondensed,
} from '../../../../../../../../helpers/format.ts';
import ChevronRight from '../../../../../../../../images/icons/chevron-right.svg?react';
import type { ChainEntity } from '../../../../../../../data/entities/chain.ts';
import type { TokenEntity } from '../../../../../../../data/entities/token.ts';
import {
  ListItemBalanceAmount,
  ListItemBalanceColumn,
  ListItemBalanceUsd,
  ListItemButton,
  ListItemName,
  ListItemRightSide,
  ListItemSide,
  ListItemTag,
} from '../../../common/CommonListStyles.tsx';
import { listItemArrow } from '../../../common/CommonListStylesRaw.ts';

export type ListItemProps = {
  selectionId: string;
  tokens: TokenEntity[];
  balance?: BigNumber;
  balanceValue?: BigNumber;
  decimals: number;
  chainId: ChainEntity['id'];
  onSelect: (id: string) => void;
  css?: CssStyles;
  tag?: string;
};
export const ListItem = memo(function ListItem({
  selectionId,
  tokens,
  decimals,
  balance,
  balanceValue,
  css: cssProp,
  onSelect,
  tag,
}: ListItemProps) {
  const handleClick = useCallback(() => onSelect(selectionId), [onSelect, selectionId]);
  const tokenSymbols = useMemo(() => tokens.map(token => token.symbol), [tokens]);

  const balanceValueFormatted = useMemo(() => {
    if (!balanceValue || balanceValue.isZero()) return null;
    if (balanceValue.lt(0.01)) return '<$0.01';
    return formatLargeUsd(balanceValue);
  }, [balanceValue]);

  return (
    <ListItemButton type="button" css={cssProp} onClick={handleClick}>
      <ListItemSide>
        <TokensImage tokens={tokens} size={24} />
        <ListItemName>
          <ListJoin items={tokenSymbols} />
        </ListItemName>
        {tag ?
          <ListItemTag>{tag}</ListItemTag>
        : null}
      </ListItemSide>
      <ListItemRightSide>
        {balance ?
          <ListItemBalanceColumn>
            <ListItemBalanceAmount>
              {formatTokenDisplayCondensed(balance, decimals, 8)}
            </ListItemBalanceAmount>
            {balanceValueFormatted != null ?
              <ListItemBalanceUsd>{balanceValueFormatted}</ListItemBalanceUsd>
            : null}
          </ListItemBalanceColumn>
        : null}
        <ChevronRight className={cx('list-item-arrow', css(listItemArrow))} />
      </ListItemRightSide>
    </ListItemButton>
  );
});
