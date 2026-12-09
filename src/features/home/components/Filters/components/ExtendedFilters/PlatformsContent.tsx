import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { css } from '#styles/css';
import { styled } from '#styles/jsx';
import { Scrollable } from '../../../../../../components/Scrollable/Scrollable.tsx';
import { useBreakpoint } from '../../../../../../hooks/useBreakpoint.ts';
import ArrowBackIcon from '../../../../../../images/icons/chevron-right.svg?react';
import { FilterContent } from '../../../../../data/reducers/filtered-vaults-types.ts';
import { selectFilterPlatformIds } from '../../../../../data/selectors/filtered-vaults.ts';
import { selectFilterPlatforms } from '../../../../../data/selectors/platforms.ts';
import { useAppSelector } from '../../../../../data/store/hooks.ts';
import { PlatformChecklist } from '../PlatformFilters/PlatformCheckList.tsx';
import {
  ArrowBack,
  ButtonFilter,
  ButtonLabelContainer,
  ContentHeader,
  IconContainer,
  Label,
  MobileContentContainer,
  Title,
} from './FilterContainers.tsx';
import type { FilterContentProps } from './FilterContent.tsx';

export const PlatformsButton = memo<FilterContentProps>(function PlatformsButton({
  handleContent,
}) {
  const { t } = useTranslation();

  const platforms = useAppSelector(selectFilterPlatforms);
  const platformsIds = useAppSelector(selectFilterPlatformIds);

  const platformLabel = useMemo(() => {
    if (platformsIds.length === 1) {
      return platforms.filter(p => p.id === platformsIds[0])[0];
    }
    return null;
  }, [platforms, platformsIds]);

  const label = useMemo(() => {
    return platformsIds.length === 0
      ? t('All')
      : platformsIds.length === 1 && platformLabel
        ? platformLabel.name
        : t('Select-CountSelected', { count: platformsIds.length });
  }, [platformLabel, platformsIds.length, t]);

  return (
    <ButtonFilter
      borderless={true}
      size="md"
      variant="filter"
      onClick={() => handleContent(FilterContent.Platform)}
    >
      <ButtonLabelContainer>
        {t('Filter-Platform')} <Label>{label}</Label>
      </ButtonLabelContainer>
      <IconContainer>
        <ArrowBackIcon />
      </IconContainer>
    </ButtonFilter>
  );
});

export const Platforms = memo<FilterContentProps>(function Platforms({ handleContent }) {
  const { t } = useTranslation();
  const isDesktop = useBreakpoint({ from: 'lg' });
  return (
    <>
      {isDesktop ? (
        <ContentHeader>
          <BackButton onClick={() => handleContent(FilterContent.Filter)}>
            <ArrowBack />
          </BackButton>
          <Title>{t('Platforms')}</Title>
        </ContentHeader>
      ) : null}

      <Scrollable sizing="content" css={scrollableCss}>
        <ScrollableContainer>
          <PlatformChecklist />
        </ScrollableContainer>
      </Scrollable>
    </>
  );
});

const scrollableCss = css.raw({
  lg: {
    maxHeight: '340px',
  },
});

const BackButton = styled('button', {
  base: {
    backgroundColor: 'transparent',
    border: 'none',
    height: '20px',
    width: '20px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const ScrollableContainer = styled(MobileContentContainer, {
  base: {
    lg: {
      overflowY: 'auto',
      rowGap: '8px',
      backgroundColor: 'transparent',
      paddingBottom: '16px',
      borderRadius: '0px',
      padding: '0px',
      paddingInline: '16px',
    },
  },
});
