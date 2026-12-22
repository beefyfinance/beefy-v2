import { describe, expect, it } from 'vitest';
import { BIG_ZERO } from '../../../../helpers/big-number.ts';
import { makeBridgeState } from './bridge.test-helper.ts';
import { bridgeActions, bridgeSlice } from './bridge.ts';
import { type BridgeState, FormStep } from './bridge-types.ts';

const { reducer } = bridgeSlice;

function route(state: BridgeState) {
  return `${state.form?.from} -> ${state.form?.to}`;
}

describe('setFromChain', () => {
  it('keeps the destination when the new origin can reach it', () => {
    const state = makeBridgeState('ethereum', 'base');
    expect(route(reducer(state, bridgeActions.setFromChain({ chainId: 'optimism' })))).toBe(
      'optimism -> base'
    );
  });

  it('moves to the first reachable destination when the new origin cannot reach the current one', () => {
    const state = makeBridgeState('ethereum', 'base');
    expect(route(reducer(state, bridgeActions.setFromChain({ chainId: 'sonic' })))).toBe(
      'sonic -> ethereum'
    );
  });

  it('moves to the first reachable destination when the new origin is the current one', () => {
    const state = makeBridgeState('ethereum', 'base');
    expect(route(reducer(state, bridgeActions.setFromChain({ chainId: 'base' })))).toBe(
      'base -> optimism'
    );
  });
});

describe('setToChain', () => {
  it('sets a destination the origin can reach', () => {
    const state = makeBridgeState('ethereum', 'optimism');
    expect(route(reducer(state, bridgeActions.setToChain({ chainId: 'base' })))).toBe(
      'ethereum -> base'
    );
  });

  it('keeps the origin and moves to its first reachable destination when it cannot reach the chosen one', () => {
    const state = makeBridgeState('ethereum', 'base');
    expect(route(reducer(state, bridgeActions.setToChain({ chainId: 'sonic' })))).toBe(
      'ethereum -> optimism'
    );
  });

  it('keeps the origin when it is chosen as the destination', () => {
    const state = makeBridgeState('sonic', 'ethereum');
    expect(route(reducer(state, bridgeActions.setToChain({ chainId: 'sonic' })))).toBe(
      'sonic -> ethereum'
    );
  });
});

describe('reverseDirection', () => {
  it('swaps origin and destination', () => {
    const state = makeBridgeState('ethereum', 'base');
    expect(route(reducer(state, bridgeActions.reverseDirection()))).toBe('base -> ethereum');
  });

  it('does not leave a route without a bridge when only one direction exists', () => {
    const state = makeBridgeState('sonic', 'ethereum');
    expect(route(reducer(state, bridgeActions.reverseDirection()))).toBe('ethereum -> optimism');
  });
});

describe('an origin with no destinations', () => {
  it.each([
    ['only receives', 'polygon'],
    ['is not a bridge chain', 'arbitrum'],
  ] as const)('is rejected by setFromChain when it %s', (_, chainId) => {
    const state = makeBridgeState('ethereum', 'base');
    expect(() => reducer(state, bridgeActions.setFromChain({ chainId }))).toThrow(
      `No destinations for ${chainId}`
    );
  });

  it('is rejected by reverseDirection', () => {
    const state = makeBridgeState('ethereum', 'polygon');
    expect(() => reducer(state, bridgeActions.reverseDirection())).toThrow(
      'No destinations for polygon'
    );
  });
});

describe('changing the route', () => {
  it.each([
    ['setFromChain', bridgeActions.setFromChain({ chainId: 'optimism' })],
    ['setToChain', bridgeActions.setToChain({ chainId: 'optimism' })],
    ['reverseDirection', bridgeActions.reverseDirection()],
  ])('%s clears the amount, receiver and quotes and returns to the preview', (_, action) => {
    const state = makeBridgeState('ethereum', 'base');
    const next = reducer(
      {
        ...state,
        form: state.form && { ...state.form, step: FormStep.SelectToNetwork },
        quote: { ...state.quote, status: 'fulfilled', selected: 'axelar', requestId: 'req' },
      },
      action
    );
    expect(next.form).toMatchObject({
      step: FormStep.Preview,
      input: { amount: BIG_ZERO, max: false },
      receiverIsDifferent: false,
      receiverAddress: undefined,
    });
    expect(next.quote).toMatchObject({ status: 'idle', selected: undefined, requestId: undefined });
  });

  it.each([
    ['setFromChain', bridgeActions.setFromChain({ chainId: 'optimism' })],
    ['setToChain', bridgeActions.setToChain({ chainId: 'optimism' })],
    ['reverseDirection', bridgeActions.reverseDirection()],
  ])('%s throws before the form is initialized', (_, action) => {
    const state = { ...makeBridgeState('ethereum', 'base'), form: undefined };
    expect(() => reducer(state, action)).toThrow('Bridge form not initialized');
  });
});
