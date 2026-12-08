import { selectTreasuryTokensExposure } from '../../../data/selectors/treasury.ts';
import { useAppSelector } from '../../../data/store/hooks.ts';
import { deepEqualBigNumberAware } from '../../../data/utils/selector-equality.ts';
import { TreasuryExposureChart } from '../ExposureChart/TreasuryExposureChart.tsx';

export const TreasuryTokensExposure = () => {
  const tokenExposure = useAppSelector(selectTreasuryTokensExposure, deepEqualBigNumberAware);

  return <TreasuryExposureChart data={tokenExposure} />;
};
