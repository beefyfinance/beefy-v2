import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { FullscreenTechLoader } from '../../../../components/TechLoader/TechLoader.tsx';

export const Loading = memo(function Loading() {
  const { t } = useTranslation();

  return <FullscreenTechLoader text={t('Vaults-LoadingData')} />;
});
