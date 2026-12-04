import { describe, expect, it, vi } from 'vitest';
import { transactSetInputAmount, transactSetUnstake } from '../actions/transact.ts';
import { baseWeth, bn, erc20Token } from '../apis/transact/helpers/same-balance.test-helper.ts';
import { TransactMode } from '../reducers/wallet/transact-types.ts';
import { transactReducer } from '../reducers/wallet/transact.ts';
import type { BeefyDispatchFn, BeefyState } from '../store/types.ts';
import type * as walletSelectors from './wallet.ts';
import {
  selectTransactInputMaxes,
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
function makeWithdrawState(withBoost: boolean | undefined, inWallet = '4'): BeefyState {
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
              byChainId: { base: { byTokenAddress: { [moo.address]: { balance: bn(inWallet) } } } },
              byBoostId: { live: { balance: bn('10') } },
            },
          },
        },
      },
    },
  });
  return state;
}

function makeStore(initial: BeefyState) {
  let state = initial;
  const getState = () => state;
  const dispatch = ((action: Parameters<typeof transactReducer>[1]) => {
    state = { ...state, ui: { ...state.ui, transact: transactReducer(state.ui.transact, action) } };
  }) as unknown as BeefyDispatchFn;
  return { getState, dispatch };
}

describe('selectTransactWithdrawAvailableInShareToken', () => {
  it('adds the staked shares to the wallet shares when unstaking', () => {
    expect(selectTransactWithdrawAvailableInShareToken(makeWithdrawState(false))).toEqual(bn('4'));
    expect(selectTransactWithdrawAvailableInShareToken(makeWithdrawState(true))).toEqual(bn('14'));
  });

  it('unstakes by default, even with shares in the wallet', () => {
    expect(selectTransactWithdrawAvailableInShareToken(makeWithdrawState(undefined))).toEqual(
      bn('14')
    );
  });
});

describe('selectTransactRouteUsesBoost', () => {
  const withInput = (state: BeefyState, amount: string, max = false) => {
    Object.assign(state.ui.transact, { inputAmounts: [bn(amount)], inputMaxes: [max] });
    return state;
  };

  it('unstakes only when the wallet shares (8 WETH) do not cover the amount', () => {
    expect(selectTransactRouteUsesBoost(withInput(makeWithdrawState(true), '8'))).toBe(false);
    expect(selectTransactRouteUsesBoost(withInput(makeWithdrawState(true), '8.01'))).toBe(true);
    expect(selectTransactRouteUsesBoost(withInput(makeWithdrawState(true), '28', true))).toBe(true);
    expect(selectTransactRouteUsesBoost(withInput(makeWithdrawState(false), '28', true))).toBe(
      false
    );
  });
});

describe('transactSetUnstake', () => {
  it('keeps MAX at what the new choice can spend, both ways', () => {
    const { getState, dispatch } = makeStore(makeWithdrawState(false));
    dispatch(transactSetInputAmount({ index: 0, amount: bn('8'), max: true }));

    transactSetUnstake(true)(dispatch, getState, undefined as never);
    expect(getState().ui.transact.inputAmounts).toEqual([bn('28')]);
    expect(selectTransactInputMaxes(getState())).toEqual([true]);

    transactSetUnstake(false)(dispatch, getState, undefined as never);
    expect(getState().ui.transact.inputAmounts).toEqual([bn('8')]);
    expect(selectTransactInputMaxes(getState())).toEqual([true]);
  });

  it('keeps MAX through a choice with nothing to spend', () => {
    const { getState, dispatch } = makeStore(makeWithdrawState(true, '0'));
    dispatch(transactSetInputAmount({ index: 0, amount: bn('20'), max: true }));

    transactSetUnstake(false)(dispatch, getState, undefined as never);
    expect(getState().ui.transact.inputAmounts[0].isZero()).toBe(true);

    transactSetUnstake(true)(dispatch, getState, undefined as never);
    expect(getState().ui.transact.inputAmounts).toEqual([bn('20')]);
    expect(selectTransactInputMaxes(getState())).toEqual([true]);
  });

  it('clears a typed amount', () => {
    const { getState, dispatch } = makeStore(makeWithdrawState(false));
    dispatch(transactSetInputAmount({ index: 0, amount: bn('3'), max: false }));

    transactSetUnstake(true)(dispatch, getState, undefined as never);
    expect(getState().ui.transact.inputAmounts).toEqual([bn('0')]);
    expect(selectTransactInputMaxes(getState())).toEqual([false]);
  });
});
