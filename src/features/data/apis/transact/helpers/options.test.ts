import { describe, expect, it } from 'vitest';
import type { DepositOption } from '../transact-types.ts';
import { dropSingleIdentityOption, isSwaplessZapOption } from './options.ts';

const usdc = { address: '0xUSDC' };
const eth = { address: '0xETH' };

describe('dropSingleIdentityOption', () => {
  it('drops the identity option but keeps swap routes and other strategies', () => {
    const options = [
      { id: 'identity', strategyId: 'single', inputs: [usdc], wantedOutputs: [usdc] },
      { id: 'swap', strategyId: 'single', inputs: [eth], wantedOutputs: [usdc] },
      { id: 'other', strategyId: 'curve', inputs: [usdc], wantedOutputs: [usdc] },
    ];

    expect(dropSingleIdentityOption(options, '0xusdc').map(o => o.id)).toEqual(['swap', 'other']);
  });
});

describe('isSwaplessZapOption', () => {
  const option = (fields: Record<string, unknown>) =>
    ({ inputs: [usdc], wantedOutputs: [eth], ...fields }) as unknown as DepositOption;

  it.each([
    ['single identity', { strategyId: 'single', wantedOutputs: [usdc] }],
    ['curve direct', { strategyId: 'curve', via: 'direct' }],
    ['balancer direct', { strategyId: 'balancer', via: 'direct' }],
    ['pendle direct', { strategyId: 'pendle-v2', via: 'direct' }],
    ['uniswap-like pool swap', { strategyId: 'solidly', swapVia: 'pool' }],
  ])('%s is direct', (_name, fields) => {
    expect(isSwaplessZapOption(option(fields))).toBe(true);
  });

  it.each([
    ['single swap', { strategyId: 'single' }],
    ['curve via aggregator', { strategyId: 'curve', via: 'aggregator' }],
    ['balancer break-only', { strategyId: 'balancer', via: 'break-only' }],
    ['uniswap-like via aggregator', { strategyId: 'uniswap-v2', swapVia: 'aggregator' }],
    ['uniswap-like break into both tokens', { strategyId: 'solidly' }],
    ['gamma', { strategyId: 'gamma', swapVia: 'aggregator' }],
  ])('%s is not direct', (_name, fields) => {
    expect(isSwaplessZapOption(option(fields))).toBe(false);
  });
});
