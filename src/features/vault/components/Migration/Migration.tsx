import { memo, useCallback, useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { AlertError } from '../../../../components/Alerts/Alerts.tsx';
import { Button } from '../../../../components/Button/Button.tsx';
import {
  errorToString,
  formatLargeUsdAtPrice,
  formatTokenDisplayCondensed,
} from '../../../../helpers/format.ts';
import { migratorExecute, migratorLoad, migratorUpdate } from '../../../data/actions/migrator.ts';
import { isVaultActive, type VaultEntity } from '../../../data/entities/vault.ts';
import {
  selectMigrationIdsByVaultId,
  selectMigrationVaultUserState,
  selectMigratorById,
} from '../../../data/selectors/migration.ts';
import { selectIsVaultGeoBlockedForUser } from '../../../data/selectors/restrictions.ts';
import {
  selectIsMigrationStepping,
  selectIsStepperStepping,
} from '../../../data/selectors/stepper.ts';
import { selectTokenPriceByAddress } from '../../../data/selectors/tokens.ts';
import { selectTransactExecuting } from '../../../data/selectors/transact.ts';
import {
  selectVaultById,
  selectVaultStrategyAddressOrUndefined,
} from '../../../data/selectors/vaults.ts';
import { selectWalletAddressIfKnown } from '../../../data/selectors/wallet.ts';
import { useAppDispatch, useAppSelector } from '../../../data/store/hooks.ts';
import { ActionConnectSwitch } from '../Actions/Transact/CommonActions/CommonActions.tsx';
import { Card } from '../Card/Card.tsx';
import { CardContent } from '../Card/CardContent.tsx';
import { CardHeader } from '../Card/CardHeader.tsx';
import { CardTitle } from '../Card/CardTitle.tsx';

interface MigrationProps {
  vaultId: VaultEntity['id'];
}

export const Migration = memo(function Migration({ vaultId }: MigrationProps) {
  const walletAddress = useAppSelector(selectWalletAddressIfKnown);
  const migrationIds = useAppSelector(state => selectMigrationIdsByVaultId(state, vaultId));
  const strategyAddress = useAppSelector(state =>
    selectVaultStrategyAddressOrUndefined(state, vaultId)
  );
  const isActive = useAppSelector(state => isVaultActive(selectVaultById(state, vaultId)));
  const isGeoBlocked = useAppSelector(state => selectIsVaultGeoBlockedForUser(state, vaultId));

  if (!isActive || isGeoBlocked || !walletAddress || !migrationIds?.length || !strategyAddress) {
    return null;
  }

  return migrationIds.map(migrationId => {
    return (
      <WithMigrator
        key={`${vaultId}-${walletAddress}-${migrationId}`}
        vaultId={vaultId}
        migrationId={migrationId}
        walletAddress={walletAddress}
      />
    );
  });
});

type MigratorProps = {
  migrationId: string;
  vaultId: VaultEntity['id'];
  walletAddress: string;
};

const WithMigrator = memo(function WithMigrator(props: MigratorProps) {
  const dispatch = useAppDispatch();
  const { migrationId } = props;
  const migrator = useAppSelector(state => selectMigratorById(state, migrationId));
  const shouldLoad = migrator === undefined;

  useEffect(() => {
    if (shouldLoad) {
      dispatch(migratorLoad({ migrationId }));
    }
  }, [migrationId, dispatch, shouldLoad]);

  if (migrator?.status !== 'fulfilled') {
    return null;
  }

  return <Migrator {...props} />;
});

const Migrator = memo(function Migrator({ vaultId, migrationId, walletAddress }: MigratorProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const userState = useAppSelector(state =>
    selectMigrationVaultUserState(state, migrationId, vaultId, walletAddress)
  );
  const migrator = useAppSelector(state => selectMigratorById(state, migrationId));
  const isBusy = useAppSelector(selectIsStepperStepping);
  const isMigrating = useAppSelector(state => selectIsMigrationStepping(state, vaultId));
  const isExecuting = useAppSelector(selectTransactExecuting);
  const { chainId, depositTokenAddress } = useAppSelector(state => selectVaultById(state, vaultId));
  const price = useAppSelector(state =>
    selectTokenPriceByAddress(state, chainId, depositTokenAddress)
  );

  // the unstake zeroes the balance, so hold the last one until the whole migration ends
  const [shownState, setShownState] = useState(userState);
  const [error, setError] = useState<string>();
  if (!isMigrating && shownState !== userState) {
    setShownState(userState);
    // fresh data may have cleared what stopped the last click, e.g. a repaid loan
    setError(undefined);
  }

  useEffect(() => {
    const staleAfter = 60_000; // 1 minute
    let isMounted = true;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const shouldUpdate = () => {
      if (isBusy || !isMounted) {
        return false;
      }
      return (
        !userState ||
        (userState.status !== 'pending' &&
          Date.now() - userState.lastRequest.timestamp > staleAfter)
      );
    };

    const doUpdate = () => {
      if (shouldUpdate()) {
        dispatch(migratorUpdate({ vaultId, migrationId, walletAddress }))
          .finally(waitAndPoll)
          .catch(e => {
            console.error('Error updating migrator data', e);
          });
      } else if (isMounted) {
        waitAndPoll();
      }
    };

    const waitAndPoll = () => {
      if (!isMounted) {
        return;
      }

      timeoutId = setTimeout(doUpdate, staleAfter);
    };

    doUpdate();

    return () => {
      isMounted = false;
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
    };
  }, [dispatch, migrationId, userState, vaultId, walletAddress, isBusy]);

  const handleMigrateAll = useCallback(() => {
    setError(undefined);
    dispatch(migratorExecute({ vaultId, t, migrationId, walletAddress }))
      .then(action => {
        // a refused second click isn't an error
        if (migratorExecute.rejected.match(action) && !action.meta.condition) {
          setError(errorToString(action.error));
        }
      })
      .catch(e => console.error('Error executing migration', e));
  }, [dispatch, migrationId, t, vaultId, walletAddress]);

  if (
    migrator?.status !== 'fulfilled' ||
    !shownState ||
    !shownState.lastFulfilled ||
    !shownState.data.balance.gt(0)
  ) {
    return null;
  }

  const { name, icon } = migrator;
  const {
    status,
    data: { balance, total, symbol },
  } = shownState;
  const isUpdating = status === 'pending';

  return (
    <Card>
      <Header>
        <Title>{t('Migration-Title', { migrator: name })}</Title>
        <Icon alt="" aria-hidden="true" src={icon} />
      </Header>
      <Content>
        <div>
          <Trans
            t={t}
            i18nKey={total ? 'Migration-Text-Partial' : 'Migration-Text'}
            components={{
              Balance: <Balance updating={isUpdating} />,
              Usd: <Balance updating={isUpdating} hidden={price.isZero()} />,
            }}
            values={{
              balance: formatTokenDisplayCondensed(balance, 18),
              total: formatTokenDisplayCondensed(total ?? balance, 18),
              migrator: name,
              symbol: symbol || 'LP tokens',
              usd: formatLargeUsdAtPrice(balance, price),
            }}
          />
        </div>
        <ActionConnectSwitch chainId={chainId}>
          <Button
            onClick={handleMigrateAll}
            variant="cta"
            fullWidth={true}
            borderless={true}
            disabled={isBusy || isUpdating || isExecuting}
          >
            {t('Migration-Action')}
          </Button>
        </ActionConnectSwitch>
        {error ? <AlertError>{t('Migration-Error', { error })}</AlertError> : null}
      </Content>
    </Card>
  );
});

// same height as the Deposit/Withdraw tab bar below it
const Header = styled(CardHeader, {
  base: {
    flexWrap: 'nowrap',
  },
  variants: {
    padding: {
      default: {
        sm: { padding: '16px 24px' },
      },
    },
  },
});

const Title = styled(CardTitle, {
  base: {
    textStyle: 'body.medium',
  },
});

const Icon = styled('img', {
  base: {
    width: '24px',
    height: '24px',
    objectFit: 'contain',
    flexShrink: 0,
  },
});

// matches the deposit form's top padding below the tabs
const Content = styled(CardContent, {
  base: {
    textStyle: 'body',
    color: 'text.middle',
    rowGap: '16px',
    sm: {
      paddingTop: '20px',
    },
  },
});

const Balance = styled('span', {
  base: {
    opacity: '1',
    transition: 'opacity 500ms ease-in-out',
  },
  variants: {
    updating: {
      true: {
        animation: 'fadeUpdating 2000ms ease-in-out infinite',
        opacity: '0.8',
      },
    },
  },
});
