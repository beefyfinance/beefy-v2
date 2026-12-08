import { isEqual } from 'lodash-es';
import { memo, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { Button } from '../../../../../../components/Button/Button.tsx';
import { ScrollableDrawer } from '../../../../../../components/ScrollableDrawer/ScrollableDrawer.tsx';
import ClearIcon from '../../../../../../images/icons/clear.svg?react';
import type { ChainId } from '../../../../../data/entities/chain.ts';
import { filteredVaultsActions } from '../../../../../data/reducers/filtered-vaults.ts';
import { FilterContent } from '../../../../../data/reducers/filtered-vaults-types.ts';
import {
  selectFilterChainIds,
  selectFilterContent,
  selectFilteredVaultCount,
  selectFilterPlatformIds,
} from '../../../../../data/selectors/filtered-vaults.ts';
import { useAppDispatch, useAppSelector } from '../../../../../data/store/hooks.ts';
import { ExtendedFilters } from './ExtendedFilters.tsx';

export type MobileFiltersProps = {
  open: boolean;
  onClose: () => void;
};

export const MobileFilters = memo<MobileFiltersProps>(function MobileFilters({ open, onClose }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const filteredVaultCount = useAppSelector(selectFilteredVaultCount);
  const content = useAppSelector(selectFilterContent);
  const platforms = useAppSelector(selectFilterPlatformIds);
  const chains = useAppSelector(selectFilterChainIds);
  const [platformsCopy, setPlatformsCopy] = useState<string[]>(platforms);
  const [chainsCopy, setChainsCopy] = useState<ChainId[]>(chains);

  const handleReset = useCallback(() => {
    if (content === FilterContent.Filter) {
      dispatch(filteredVaultsActions.reset());
      onClose();
    }

    if (content === FilterContent.Platform) {
      if (!isEqual(platforms, platformsCopy)) {
        dispatch(filteredVaultsActions.update({ platformIds: platformsCopy }));
      }
    }

    if (content === FilterContent.Chains) {
      if (!isEqual(chains, chainsCopy)) {
        dispatch(filteredVaultsActions.update({ chainIds: chainsCopy }));
      }
    }

    dispatch(filteredVaultsActions.setFilterContent(FilterContent.Filter));
  }, [content, dispatch, onClose, platforms, platformsCopy, chains, chainsCopy]);

  const handleShow = useCallback(() => {
    if (content !== FilterContent.Filter) {
      dispatch(filteredVaultsActions.setFilterContent(FilterContent.Filter));
    } else {
      onClose();
    }
  }, [content, dispatch, onClose]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: snapshot the filters only when the panel changes
  useEffect(() => {
    if (content === FilterContent.Platform) {
      setPlatformsCopy(platforms);
    }

    if (content === FilterContent.Chains) {
      setChainsCopy(chains);
    }
  }, [content]);

  return (
    <ScrollableDrawer
      open={open}
      onClose={onClose}
      mainChildren={<ExtendedFilters />}
      footerChildren={
        <>
          <ClearButton borderless={true} onClick={handleReset}>
            {content !== FilterContent.Filter ? (
              t('Filter-Cancel')
            ) : (
              <>
                {t('Filter-Clear')}
                <ClearIcon />
              </>
            )}
          </ClearButton>
          <Button style={{ width: '70%' }} variant="cta" borderless={true} onClick={handleShow}>
            {t('Filter-ShownVaults', { number: filteredVaultCount })}
          </Button>
        </>
      }
    />
  );
});

const ClearButton = styled(Button, {
  base: {
    gap: '4px',
    width: '30%',
    '& svg': {
      flexShrink: 0,
    },
  },
});
