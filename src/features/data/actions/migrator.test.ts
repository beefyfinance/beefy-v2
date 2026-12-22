import type { TFunction } from 'react-i18next';
import { HttpRequestError } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeefyState } from '../store/types.ts';

const gates = { active: true, geoBlocked: false, executing: false, stepping: false };
const execute = vi.fn();

vi.mock('../apis/instances.ts', () => ({
  getMigrationApi: async () => ({ getMigrator: async () => ({ execute }) }),
}));
vi.mock('../entities/vault.ts', () => ({ isVaultActive: () => gates.active }));
vi.mock('../selectors/vaults.ts', async importOriginal => ({
  ...(await importOriginal<object>()),
  selectVaultById: () => ({ id: 'v', chainId: 'base' }),
}));
vi.mock('../selectors/migration.ts', () => ({
  selectMigrationVaultUserData: () => ({ balance: 1 }),
  selectMigratorById: () => undefined,
}));
vi.mock('../selectors/restrictions.ts', () => ({
  selectIsVaultGeoBlockedForUser: () => gates.geoBlocked,
}));
vi.mock('../selectors/transact.ts', () => ({ selectTransactExecuting: () => gates.executing }));
vi.mock('../selectors/stepper.ts', () => ({ selectIsStepperStepping: () => gates.stepping }));
vi.mock('./wallet/stepper.ts', () => ({
  stepperStartWithSteps: () => ({ type: 'stepper/startWithSteps' }),
}));

const { migratorExecute } = await import('./migrator.ts');

const t = ((key: string) => key) as unknown as TFunction;
const WALLET = '0x00000000000000000000000000000000000000ee';

async function run() {
  const dispatch = vi.fn();
  const action = await migratorExecute({
    vaultId: 'v',
    migrationId: 'm',
    walletAddress: WALLET,
    t,
  })(dispatch, () => ({}) as BeefyState, undefined);
  const types = dispatch.mock.calls.map(([a]) => (a as { type: string }).type);
  const executing = dispatch.mock.calls
    .map(([a]) => a as { type: string; payload?: unknown })
    .filter(a => a.type === 'transact/setExecuting')
    .map(a => a.payload);
  return { action, types, executing };
}

beforeEach(() => {
  Object.assign(gates, { active: true, geoBlocked: false, executing: false, stepping: false });
  execute.mockReset().mockResolvedValue({ migrationId: 'm', steps: [] });
});

describe('migratorExecute', () => {
  it('starts the steps and releases the executing flag', async () => {
    const { action, types, executing } = await run();
    expect(migratorExecute.fulfilled.match(action)).toBe(true);
    expect(types).toContain('stepper/startWithSteps');
    expect(executing).toEqual([true, false]);
  });

  it.each([
    ['geo blocked', { geoBlocked: true }],
    ['not active', { active: false }],
  ])('refuses when the vault is %s, like the deposit form', async (_name, gate) => {
    Object.assign(gates, gate);
    const { action, types, executing } = await run();
    expect(migratorExecute.rejected.match(action) && action.error.message).toBe(
      'Migration-Error-Unavailable'
    );
    expect(execute).not.toHaveBeenCalled();
    expect(types).not.toContain('stepper/startWithSteps');
    expect(executing).toEqual([true, false]);
  });

  it('releases the executing flag when building the steps fails', async () => {
    execute.mockRejectedValue(new Error('Migration-Error-Debt'));
    const { action, executing } = await run();
    expect(migratorExecute.rejected.match(action) && action.error.message).toBe(
      'Migration-Error-Debt'
    );
    expect(executing).toEqual([true, false]);
  });

  it('shows the short message of an rpc error, not the request details', async () => {
    execute.mockRejectedValue(new HttpRequestError({ url: 'https://rpc.example', body: {} }));
    const { action } = await run();
    expect(migratorExecute.rejected.match(action) && action.error.message).toBe(
      'HTTP request failed.'
    );
  });

  it.each([
    ['steps are being prepared', { executing: true }],
    ['the stepper is open', { stepping: true }],
  ])('ignores a click while %s', async (_name, gate) => {
    Object.assign(gates, gate);
    const { action, types } = await run();
    expect(migratorExecute.rejected.match(action) && action.meta.condition).toBe(true);
    expect(types).toEqual([]);
    expect(execute).not.toHaveBeenCalled();
  });
});
