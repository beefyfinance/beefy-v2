import icon from '../../../../../images/platforms/fx.svg?url';
import type { Migrator } from '../migration-types.ts';
import { buildExecute, buildUpdate } from '../utils.ts';
import { getBalance, unstakeCall } from './ethereum-curve.ts';

const id = 'fx';

// f(x) gauges are Curve-style: strategy.gauge(), balanceOf and withdraw(uint256)
export const migrator: Migrator<typeof id> = {
  id,
  name: 'f(x) Protocol',
  icon,
  update: buildUpdate(id, getBalance),
  execute: buildExecute(id, unstakeCall),
};
