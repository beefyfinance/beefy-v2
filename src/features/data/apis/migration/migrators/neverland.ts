import icon from '../../../../../images/platforms/neverland.svg?url';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import { getBalance, unstakeCall } from './aave-v3.ts';

const id = 'neverland';

// Aave v3 fork, same strategy getters and pool interface
export const migrator: Migrator<typeof id> = {
  id,
  name: 'Neverland',
  icon,
  update: buildUpdate(id, getBalance, { useDepositTokenSymbol: true }),
  execute: buildExecute(id, unstakeCall),
};
