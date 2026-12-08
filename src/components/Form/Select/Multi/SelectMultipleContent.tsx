import { memo, useDeferredValue, useMemo, useState } from 'react';
import { isDefined } from '../../../../features/data/utils/array-utils.ts';
import { SearchInput } from '../../Input/SearchInput.tsx';
import { Option } from '../Option.tsx';
import { OptionBadge } from '../OptionBadge.tsx';
import { OptionButton } from '../OptionButton.tsx';
import { OptionIcon } from '../OptionIcon.tsx';
import { OptionLabel } from '../OptionLabel.tsx';
import type { CommonProps, SearchFunction, SelectItem } from '../types.ts';
import { defaultSearchFunction } from './helpers.ts';

interface SelectMultipleContentProps<TItem extends SelectItem = SelectItem>
  extends CommonProps<TItem> {
  options: TItem[];
  selected: TItem['value'][];
  activeIndex: number | null;
  allSelected: boolean;
  noneSelected: boolean;
  getItemProps: (index: number) => Record<string, unknown>;
  setListRefs: ((el: HTMLButtonElement | null) => void)[];
  searchEnabled?: boolean;
  searchFunction?: SearchFunction<TItem>;
  placeholder?: string;
  autoFocus?: boolean;
}

export const SelectMultipleContent = memo(function SelectMultipleContent<
  TItem extends SelectItem = SelectItem,
>({
  options,
  selected,
  activeIndex,
  allSelected,
  noneSelected,
  getItemProps,
  setListRefs,
  searchEnabled = false,
  searchFunction = defaultSearchFunction,
  OptionComponent = Option,
  OptionButtonComponent = OptionButton,
  OptionLabelComponent = OptionLabel,
  OptionStartAdornmentComponent = OptionIcon,
  OptionBadgeComponent = OptionBadge,
  OptionEndAdornmentComponent,
  placeholder,
  autoFocus = false,
}: SelectMultipleContentProps<TItem>) {
  const [searchText, setSearchText] = useState<string>('');
  const deferredSearchText = useDeferredValue(searchText);

  const disabledIndexes = useMemo(() => {
    if (!searchEnabled) {
      return undefined;
    }
    if (deferredSearchText.length === 0) {
      return [];
    }
    return options
      .map((option, index) => (searchFunction(option, deferredSearchText) ? undefined : index))
      .filter(isDefined);
  }, [searchEnabled, deferredSearchText, options, searchFunction]);

  const noSearchMatches = searchEnabled && disabledIndexes?.length === options.length;

  return (
    <>
      {searchEnabled && (
        <SearchInput
          placeholder={placeholder}
          value={searchText}
          onValueChange={setSearchText}
          autoFocus={autoFocus}
        />
      )}
      <div>
        {noSearchMatches ? (
          <>No matches.</>
        ) : (
          options.map((item, index) =>
            disabledIndexes?.includes(index) ? null : (
              <OptionComponent
                key={item.value}
                item={item}
                index={index}
                active={activeIndex === index}
                selected={selected.includes(item.value) || (item.value === 'all' && allSelected)}
                allSelected={allSelected}
                noneSelected={noneSelected}
                getProps={getItemProps}
                ref={setListRefs[index]}
                ButtonComponent={OptionButtonComponent}
                LabelComponent={OptionLabelComponent}
                BadgeComponent={OptionBadgeComponent}
                StartAdornmentComponent={OptionStartAdornmentComponent}
                EndAdornmentComponent={OptionEndAdornmentComponent}
              />
            )
          )
        )}
      </div>
    </>
  );
});
