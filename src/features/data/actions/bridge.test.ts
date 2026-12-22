import { describe, expect, it, vi } from 'vitest';
import type { ChainEntity } from '../entities/chain.ts';
import { makeBridgeState, makeBridgeTokens } from '../reducers/wallet/bridge.test-helper.ts';
import type { BeefyState } from '../store/types.ts';
import { initiateBridgeForm } from './bridge.ts';

function stateOnChain(selectedChainId: ChainEntity['id'] | undefined): BeefyState {
  return {
    entities: { tokens: makeBridgeTokens() },
    ui: {
      bridge: { ...makeBridgeState('ethereum', 'base'), form: undefined },
      dataLoader: { global: { bridgeConfig: { status: 'fulfilled', lastFulfilled: 1 } } },
    },
    user: { wallet: { active: selectedChainId ? { chainId: selectedChainId } : null } },
  } as unknown as BeefyState;
}

async function initialRoute(selectedChainId: ChainEntity['id'] | undefined) {
  const thunk = initiateBridgeForm({ walletAddress: undefined });
  const { form } = await thunk(vi.fn(), () => stateOnChain(selectedChainId), undefined).unwrap();
  return `${form.from} -> ${form.to}`;
}

describe('initiateBridgeForm', () => {
  it('starts from the source chain when no chain is selected', async () => {
    expect(await initialRoute(undefined)).toBe('ethereum -> optimism');
  });

  it('starts from the source chain when the bridge does not support the selected chain', async () => {
    expect(await initialRoute('arbitrum')).toBe('ethereum -> optimism');
  });

  it('starts from the source chain when the selected chain can only receive', async () => {
    expect(await initialRoute('polygon')).toBe('ethereum -> optimism');
  });

  it('starts from the selected chain', async () => {
    expect(await initialRoute('base')).toBe('base -> optimism');
  });

  it('picks a destination the selected chain can reach', async () => {
    expect(await initialRoute('sonic')).toBe('sonic -> ethereum');
  });
});
