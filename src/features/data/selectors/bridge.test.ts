import { describe, expect, it } from 'vitest';
import type { ChainEntity } from '../entities/chain.ts';
import { makeBridgeState } from '../reducers/wallet/bridge.test-helper.ts';
import type { BeefyState } from '../store/types.ts';
import { selectBridgeCanReverse, selectBridgeOriginChainIds } from './bridge.ts';

function canReverse(from: ChainEntity['id'], to: ChainEntity['id']) {
  return selectBridgeCanReverse({
    ui: { bridge: makeBridgeState(from, to) },
  } as unknown as BeefyState);
}

describe('selectBridgeOriginChainIds', () => {
  it('lists only the chains that can send', () => {
    const state = {
      ui: { bridge: makeBridgeState('ethereum', 'base') },
    } as unknown as BeefyState;
    expect(selectBridgeOriginChainIds(state)).toEqual(['optimism', 'ethereum', 'base', 'sonic']);
  });
});

describe('selectBridgeCanReverse', () => {
  it('is true when a bridge serves the opposite direction', () => {
    expect(canReverse('ethereum', 'base')).toBe(true);
  });

  it('is false when none does, even if the destination can send elsewhere', () => {
    expect(canReverse('sonic', 'ethereum')).toBe(false);
  });
});
