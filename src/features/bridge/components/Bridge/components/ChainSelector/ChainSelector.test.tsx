import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ChainEntity } from '../../../../../data/entities/chain.ts';
import { makeBridgeState } from '../../../../../data/reducers/wallet/bridge.test-helper.ts';
import { renderTree } from '../../../../../data/selectors/subscription-stability.test-helper.tsx';
import type { BeefyState } from '../../../../../data/store/types.ts';
import { ChainSelector } from './ChainSelector.tsx';

beforeAll(() => {
  vi.stubGlobal('window', { location: { href: 'http://localhost/', search: '', hash: '' } });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

function arrowButton(from: ChainEntity['id'], to: ChainEntity['id']) {
  const { html } = renderTree(<ChainSelector />, {
    entities: {
      chains: { byId: { [from]: { id: from, name: from }, [to]: { id: to, name: to } } },
    },
    ui: { bridge: makeBridgeState(from, to) },
  } as unknown as BeefyState);
  const button = html.match(/<button[^>]*>(?=<div class="arrow-button-arrow)/)?.[0];
  expect(button).toBeDefined();
  return button;
}

describe('ChainSelector', () => {
  it('enables the arrow when the route can be reversed', () => {
    expect(arrowButton('ethereum', 'base')).not.toContain('disabled=""');
  });

  it('disables the arrow when it cannot', () => {
    expect(arrowButton('sonic', 'ethereum')).toContain('disabled=""');
  });
});
