import { describe, expect, it } from 'vitest';
import type { WalletDefinition } from '../registry-types.ts';
import { WALLET_DEFINITIONS } from './index.ts';

const RESERVED_SUBSTRINGS = ['wc@', 'walletconnect', 'wc_', 'wallet_connect'];

function walletIdProblems(definitions: readonly Pick<WalletDefinition, 'id'>[]): string[] {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const { id } of definitions) {
    if (seen.has(id)) {
      problems.push(`${id} is not unique`);
    }
    seen.add(id);
    const reserved = RESERVED_SUBSTRINGS.find(substring => id.toLowerCase().includes(substring));
    if (reserved) {
      problems.push(`${id} contains ${reserved}`);
    }
  }
  return problems;
}

describe('walletIdProblems', () => {
  it('reports a duplicate id', () => {
    expect(
      walletIdProblems([{ id: 'wc:metamask' }, { id: 'popup' }, { id: 'wc:metamask' }])
    ).toEqual(['wc:metamask is not unique']);
  });

  it.each(['WalletConnect:x', 'wc@2:core', 'wc_bridge', 'Wallet_Connect'])(
    'reports a reserved substring in %s',
    id => {
      expect(walletIdProblems([{ id }])).toHaveLength(1);
    }
  );

  it('accepts unique ids without reserved substrings', () => {
    expect(walletIdProblems([{ id: 'wc:metamask' }, { id: 'baseAccount' }])).toEqual([]);
  });
});

describe('WALLET_DEFINITIONS', () => {
  it('has unique ids without reserved substrings', () => {
    expect(walletIdProblems(WALLET_DEFINITIONS)).toEqual([]);
  });

  it('lists the wallets in display order', () => {
    expect(WALLET_DEFINITIONS.map(({ id }) => id)).toEqual([
      'wc:generic',
      'baseAccount',
      'coinbaseWallet',
      'wc:fireblocks',
      'wc:metamask',
      'wc:trust',
      'wc:cdc',
      'wc:okx',
      'wc:binance',
      'wc:bitget',
      'wc:rabby',
      'wc:core',
      'wc:safe',
    ]);
  });

  it('puts every WalletConnect wallet but the generic one in the more group, and nothing else', () => {
    const walletConnect = WALLET_DEFINITIONS.filter(
      ({ id, platforms }) => platforms.desktop.connect === 'qr' && id !== 'wc:generic'
    );

    expect(WALLET_DEFINITIONS.filter(({ group }) => group !== undefined)).toEqual(walletConnect);
    expect(walletConnect.every(({ group }) => group === 'more')).toBe(true);
  });
});
