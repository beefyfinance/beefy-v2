import { lazy, memo } from 'react';
import type { VaultEntity } from '../../../data/entities/vault.ts';
import { DisplacedBalances } from '../DisplacedBalances/DisplacedBalances.tsx';
import { Migration } from '../Migration/Migration.tsx';
import { Minters } from './Minter/Minters.tsx';
import { Transact } from './Transact/Transact.tsx';

const TransactDebugger =
  import.meta.env.DEV ?
    lazy(() => import('./Transact/TransactDebugger/TransactDebugger.tsx'))
  : undefined;

export type ActionsProps = {
  vaultId: VaultEntity['id'];
};
export const Actions = memo(function Actions({ vaultId }: ActionsProps) {
  return (
    <>
      {TransactDebugger ?
        <TransactDebugger vaultId={vaultId} />
      : null}
      <Migration vaultId={vaultId} />
      <DisplacedBalances vaultId={vaultId} />
      <Transact vaultId={vaultId} />
      <Minters vaultId={vaultId} />
    </>
  );
});
