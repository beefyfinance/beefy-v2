import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  makeBridgeState,
  makeBridgeTokens,
} from '../../../../../data/reducers/wallet/bridge.test-helper.ts';
import { renderTree } from '../../../../../data/selectors/subscription-stability.test-helper.tsx';
import type { BeefyState } from '../../../../../data/store/types.ts';
import { SelectFromChainStep } from './SelectFromChainStep.tsx';

beforeAll(() => {
  vi.stubGlobal('window', { location: { href: 'http://localhost/', search: '', hash: '' } });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

it('offers only the chains that can send', () => {
  const bridge = makeBridgeState('ethereum', 'base');
  const { html, unstable } = renderTree(<SelectFromChainStep />, {
    entities: {
      chains: {
        byId: Object.fromEntries(
          bridge.destinations.allChains.map(id => [id, { id, name: `name-${id}` }])
        ),
      },
      tokens: makeBridgeTokens(),
    },
    ui: { bridge },
  } as unknown as BeefyState);
  expect(html.match(/name-\w+/g)).toEqual([
    'name-optimism',
    'name-ethereum',
    'name-base',
    'name-sonic',
  ]);
  expect(unstable).toEqual([]);
});
