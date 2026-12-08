import { describe, expect, it, vi } from 'vitest';
import { baseWeth, bn, erc20Token } from '../apis/transact/helpers/same-balance.test-helper.ts';
import { TransactMode } from '../reducers/wallet/transact-types.ts';
import type { BeefyState } from '../store/types.ts';
import type * as walletSelectors from './wallet.ts';
import {
  selectTransactBoostAvailable,
  selectTransactOptionsForSelectionId,
  selectTransactRouteUsesBoost,
  selectTransactVisibleSelectionIds,
  selectTransactWithdrawAvailableInShareToken,
} from './transact.ts';

const USER = '0x0000000000000000000000000000000000000001';

vi.mock('./wallet.ts', async importOriginal => ({
  ...(await importOriginal<typeof walletSelectors>()),
  selectWalletAddress: () => USER,
}));

type Opt = { id: string; selectionId: string; boostId?: string };

const plain: Opt = { id: 'curve-usdc', selectionId: 'usdc' };
const boosted: Opt = { id: 'curve-usdc-boost', selectionId: 'usdc', boostId: 'live' };
const conic: Opt = { id: 'conic-eth', selectionId: 'eth' };

function makeState(withBoost: boolean | undefined, liveBoostIds: string[] = ['live']): BeefyState {
  const options = [plain, boosted, conic];
  return {
    ui: {
      transact: {
        vaultId: 'v1',
        withBoost,
        options: {
          byOptionId: Object.fromEntries(options.map(o => [o.id, o])),
          bySelectionId: { usdc: [plain.id, boosted.id], eth: [conic.id] },
        },
        selections: { allSelectionIds: ['usdc', 'eth'] },
      },
    },
    entities: {
      promos: {
        byId: Object.fromEntries(
          liveBoostIds.map(id => [id, { id, type: 'boost', vaultId: 'v1', version: 2 }])
        ),
        statusById: Object.fromEntries(liveBoostIds.map(id => [id, 'active'])),
        byVaultId: { v1: { allIds: liveBoostIds, byType: { boost: { allIds: liveBoostIds } } } },
      },
    },
  } as unknown as BeefyState;
}

describe('selectTransactOptionsForSelectionId', () => {
  it('shows the plain options when the checkbox is off', () => {
    expect(selectTransactOptionsForSelectionId(makeState(false), 'usdc')).toEqual([plain]);
  });

  it('shows the boosted counterparts when the checkbox is on or untouched', () => {
    expect(selectTransactOptionsForSelectionId(makeState(true), 'usdc')).toEqual([boosted]);
    expect(selectTransactOptionsForSelectionId(makeState(undefined), 'usdc')).toEqual([boosted]);
  });

  it('hides a selection without counterparts while the checkbox is on', () => {
    expect(selectTransactOptionsForSelectionId(makeState(true), 'eth')).toEqual([]);
    expect(selectTransactVisibleSelectionIds(makeState(true))).toEqual(['usdc']);
    expect(selectTransactVisibleSelectionIds(makeState(false))).toEqual(['usdc', 'eth']);
  });

  it('falls back to the plain options once the boost is no longer stakeable', () => {
    expect(selectTransactOptionsForSelectionId(makeState(true, []), 'usdc')).toEqual([plain]);
    expect(selectTransactBoostAvailable(makeState(true, []))).toBe(false);
  });
});

describe('selectTransactBoostAvailable', () => {
  it('is true when any fetched option can stake into the live boost', () => {
    expect(selectTransactBoostAvailable(makeState(false))).toBe(true);
    expect(selectTransactBoostAvailable(makeState(false, ['other']))).toBe(false);
  });
});

const moo = erc20Token('base', 'moo', 'moo', '0x000000000000000000000000000000000000d001', 18);

/** 4 shares in the wallet and 10 staked in the boost, each worth 2 WETH */
function makeWithdrawState(withBoost: boolean | undefined): BeefyState {
  const state = makeState(withBoost);
  const usdc = { id: 'usdc', tokens: [baseWeth] };
  Object.assign(state.ui.transact, {
    mode: TransactMode.Withdraw,
    selectedSelectionId: 'usdc',
    inputAmounts: [bn('0')],
    inputMaxes: [false],
    inputEnteredAmounts: [],
    selections: { allSelectionIds: ['usdc'], bySelectionId: { usdc }, byChainId: {} },
    quotes: {},
    confirm: {},
  });
  Object.assign(state.entities, {
    vaults: {
      byId: {
        v1: {
          id: 'v1',
          type: 'standard',
          chainId: 'base',
          depositTokenAddress: baseWeth.address,
          contractAddress: moo.address,
          receiptTokenAddress: moo.address,
        },
      },
      contractData: { byVaultId: { v1: { pricePerFullShare: bn('2') } } },
    },
    tokens: {
      byChainId: {
        base: { byAddress: { [baseWeth.address.toLowerCase()]: baseWeth, [moo.address]: moo } },
      },
    },
  });
  Object.assign(state, {
    user: {
      wallet: { address: USER },
      balance: {
        byAddress: {
          [USER]: {
            tokenAmount: {
              byChainId: { base: { byTokenAddress: { [moo.address]: { balance: bn('4') } } } },
              byBoostId: { live: { balance: bn('10') } },
            },
          },
        },
      },
    },
  });
  return state;
}

describe('selectTransactWithdrawAvailableInShareToken', () => {
  it('adds the staked shares to the wallet shares, whatever a deposit chose', () => {
    expect(selectTransactWithdrawAvailableInShareToken(makeWithdrawState(undefined))).toEqual(
      bn('14')
    );
    expect(selectTransactWithdrawAvailableInShareToken(makeWithdrawState(false))).toEqual(bn('14'));
  });
});

describe('selectTransactRouteUsesBoost', () => {
  const withInput = (state: BeefyState, amount: string, max = false) => {
    Object.assign(state.ui.transact, { inputAmounts: [bn(amount)], inputMaxes: [max] });
    return state;
  };

  it('unstakes only when the wallet shares (8 WETH) do not cover the amount', () => {
    expect(selectTransactRouteUsesBoost(withInput(makeWithdrawState(undefined), '8'))).toBe(false);
    expect(selectTransactRouteUsesBoost(withInput(makeWithdrawState(undefined), '8.01'))).toBe(
      true
    );
    expect(selectTransactRouteUsesBoost(withInput(makeWithdrawState(undefined), '28', true))).toBe(
      true
    );
  });
});
