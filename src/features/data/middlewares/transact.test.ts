// @vitest-environment happy-dom
import type { Address } from 'viem';
import { beforeEach, describe, expect, it } from 'vitest';
import { transactInvalidateOptions } from '../actions/transact.ts';
import type { WalletConnectionSummary } from '../apis/wallet/connection-types.ts';
import type { VaultEntity } from '../entities/vault.ts';
import { walletConnectionsChanged, walletOptionsChanged } from '../reducers/wallet/wallet.ts';
import type { BeefyState } from '../store/types.ts';
import type { ListenerTestStore } from './listener-store.test-helper.ts';
import { createListenerTestStore } from './listener-store.test-helper.ts';
import { addTransactListeners } from './transact.ts';

const ALICE: Address = '0xaaaa00000000000000000000000000000000000a';
const BOB: Address = '0xbbbb00000000000000000000000000000000000b';
const METAMASK = 'eip6963:io.metamask';
const VAULT_ID = 'fixture-vault';

function connection(
  account: Address,
  chainId: 'ethereum' | 'bsc' = 'ethereum'
): WalletConnectionSummary {
  return {
    walletId: METAMASK,
    accounts: [account],
    networkChainId: chainId === 'ethereum' ? 1 : 56,
    chainId,
    providedByEnvironment: true,
  };
}

function withVaultForm(vaultId: string | undefined) {
  return (state: BeefyState): BeefyState => ({
    ...state,
    entities: {
      ...state.entities,
      vaults: {
        ...state.entities.vaults,
        byId: { [VAULT_ID]: { id: VAULT_ID, chainId: 'ethereum' } as VaultEntity },
      },
    },
    ui: { ...state.ui, transact: { ...state.ui.transact, vaultId } },
  });
}

let app: ListenerTestStore;

function open(vaultId: string | undefined) {
  app = createListenerTestStore({
    listeners: [addTransactListeners],
    prepare: withVaultForm(vaultId),
  });
  app.store.dispatch(
    walletOptionsChanged({
      status: 'ready',
      platform: 'desktop',
      list: [
        {
          id: METAMASK,
          name: 'MetaMask',
          icon: 'metamask.svg',
          connect: 'external',
          installed: true,
          install: [],
          providedByEnvironment: true,
        },
      ],
    })
  );
  app.actions.length = 0;
}

function connect(account: Address, chainId?: 'ethereum' | 'bsc') {
  app.store.dispatch(walletConnectionsChanged([connection(account, chainId)]));
}

describe('transact options on an address change', () => {
  beforeEach(() => open(VAULT_ID));

  it('are invalidated when a wallet connects', () => {
    connect(ALICE);
    expect(app.dispatched(transactInvalidateOptions)).toHaveLength(1);
  });

  it('are invalidated when switching accounts', () => {
    connect(ALICE);
    connect(BOB);
    expect(app.dispatched(transactInvalidateOptions)).toHaveLength(2);
  });

  it('are kept on a chain change with the same address', () => {
    connect(ALICE);
    connect(ALICE, 'bsc');
    expect(app.dispatched(transactInvalidateOptions)).toHaveLength(1);
  });

  it('are left alone without an open vault form', () => {
    open(undefined);
    connect(ALICE);
    expect(app.dispatched(transactInvalidateOptions)).toHaveLength(0);
  });
});
