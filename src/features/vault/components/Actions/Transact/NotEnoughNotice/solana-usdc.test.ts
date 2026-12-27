import { describe, expect, it } from 'vitest';
import type { TransactOption } from '../../../../../data/apis/transact/transact-types.ts';
import { TransactMode } from '../../../../../data/reducers/wallet/transact-types.ts';
import { getSolanaUsdcBridgeUrl } from './solana-usdc.ts';

const usdc = {
  chainId: 'base',
  type: 'erc20',
  symbol: 'USDC',
  address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
};

const deposit = {
  mode: TransactMode.Deposit,
  strategyId: 'vault',
  vaultType: 'standard',
  chainId: 'base',
  inputs: [usdc],
};

describe('getSolanaUsdcBridgeUrl', () => {
  it.each([
    ['base', usdc.address, 'base'],
    ['avax', '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', 'avalanche'],
    ['arbitrum', '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 'arbitrum'],
    ['ethereum', '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 'ethereum'],
    ['optimism', '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', 'optimism'],
  ])('links only to the native USDC route for %s', (chainId, address, slug) => {
    const option = { ...deposit, chainId, inputs: [{ ...usdc, chainId, address }] };
    expect(getSolanaUsdcBridgeUrl(option as TransactOption)).toBe(
      `https://www.bitpont.com/bridge/solana/usdc/${slug}/usdc/`
    );
  });

  it.each([
    ['withdrawals', { mode: TransactMode.Withdraw }],
    ['zaps', { strategyId: 'cross-chain' }],
    ['vault transfers', { strategyId: 'vault-to-vault-single-token' }],
    ['other vault types', { vaultType: 'gov' }],
    ['empty inputs', { inputs: [] }],
    ['multiple inputs', { inputs: [usdc, usdc] }],
    ['different input chain', { inputs: [{ ...usdc, chainId: 'ethereum' }] }],
    ['gas tokens', { inputs: [{ ...usdc, type: 'native' }] }],
    [
      'USDbC with the USDC symbol',
      { inputs: [{ ...usdc, address: '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca' }] },
    ],
    [
      'unsupported destination',
      {
        chainId: 'monad',
        inputs: [
          { ...usdc, chainId: 'monad', address: '0x754704Bc059F8C67012fEd69BC8A327a5aafb603' },
        ],
      },
    ],
  ] as const)('omits the link for %s', (_, overrides) => {
    expect(getSolanaUsdcBridgeUrl({ ...deposit, ...overrides } as TransactOption)).toBeUndefined();
  });
});
