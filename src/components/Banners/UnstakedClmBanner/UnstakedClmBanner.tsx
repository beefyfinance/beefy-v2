import { memo, useCallback } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { filteredVaultsActions } from '../../../features/data/reducers/filtered-vaults.ts';
import { selectUserUnstakedClms } from '../../../features/data/selectors/balance.ts';
import { useAppDispatch, useAppSelector } from '../../../features/data/store/hooks.ts';
import { useAppNavigate } from '../../Router/useAppNavigate.ts';
import { ButtonLink } from '../Links/ButtonLink.tsx';
import { ClmBanner } from './ClmBanner.tsx';
import { UnstakedClmBannerVault } from './UnstakedClmBannerVault.tsx';

export const UnstakedClmBanner = memo(function UnstakedClmBanner() {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();
  const navigate = useAppNavigate();
  const unstakedIds = useAppSelector(selectUserUnstakedClms);
  const handleFilter = useCallback(() => {
    dispatch(filteredVaultsActions.set({ userCategory: 'deposited', onlyUnstakedClm: true }));
    navigate('/');
  }, [dispatch, navigate]);

  if (!unstakedIds.length) {
    return null;
  }

  if (unstakedIds.length === 1) {
    return <UnstakedClmBannerVault vaultId={unstakedIds[0]} />;
  }

  return (
    <ClmBanner
      text={
        <Trans
          t={t}
          i18nKey={`Banner-UnstakedClm`}
          values={{ count: unstakedIds.length }}
          components={{
            Link: <ButtonLink onClick={handleFilter} />,
          }}
        />
      }
    />
  );
});
