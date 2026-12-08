import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Scrollable } from '../../../../../../components/Scrollable/Scrollable.tsx';
import ArrowBackIcon from '../../../../../../images/icons/chevron-right.svg?react';
import { FilterContent } from '../../../../../data/reducers/filtered-vaults-types.ts';
import { selectAllChains } from '../../../../../data/selectors/chains.ts';
import { selectFilterChainIds } from '../../../../../data/selectors/filtered-vaults.ts';
import { useAppSelector } from '../../../../../data/store/hooks.ts';
import { ChainCheckList } from '../ChainFilters/ChainCheckList.tsx';
import {
  ButtonFilter,
  ButtonLabelContainer,
  IconContainer,
  Label,
  MobileContentContainer,
} from './FilterContainers.tsx';
import type { FilterContentProps } from './FilterContent.tsx';
export const Chains = memo<FilterContentProps>(function Chains() {
  return (
    <Scrollable autoHeight={true}>
      <MobileContentContainer>
        <ChainCheckList />
      </MobileContentContainer>
    </Scrollable>
  );
});

export const ChainsContentButton = memo<FilterContentProps>(function ChainsContentButton({
  handleContent,
}) {
  const { t } = useTranslation();

  const allChainsById = useAppSelector(selectAllChains);

  const selectedChainIds = useAppSelector(selectFilterChainIds);

  const chainNameLabel = useMemo(() => {
    if (selectedChainIds.length === 1) {
      return allChainsById.filter(c => c.id === selectedChainIds[0])[0];
    }
    return null;
  }, [allChainsById, selectedChainIds]);

  const label = useMemo(() => {
    return selectedChainIds.length === 0
      ? t('All')
      : selectedChainIds.length === 1 && chainNameLabel
        ? chainNameLabel.name
        : t('Select-CountSelected', { count: selectedChainIds.length });
  }, [selectedChainIds.length, t, chainNameLabel]);

  return (
    <ButtonFilter
      borderless={true}
      variant="filter"
      onClick={() => handleContent(FilterContent.Chains)}
    >
      <ButtonLabelContainer>
        {t('Filter-Chain')} <Label>{label}</Label>
      </ButtonLabelContainer>
      <IconContainer>
        <ArrowBackIcon />
      </IconContainer>
    </ButtonFilter>
  );
});
