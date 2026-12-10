import {
  array,
  is,
  nonEmpty,
  number,
  object,
  parseJson,
  pipe,
  record,
  string,
  unknown,
} from 'valibot';
import { safeStorage } from '../../../../helpers/storage.ts';
import { walletKeyValueStorage } from './wagmi/storage.ts';

const WALLETCONNECT_SESSION_KEY_PREFIX = 'wc@2:client:0.3:';
const WALLETCONNECT_SESSION_KEY_SUFFIX = '//session';
const COINBASE_WALLET_SIGNER_TYPE_KEY = '-CBWSDK:SignerConfigurator:SignerType';
const BASE_ACCOUNT_STORE_KEY = 'base-acc-sdk.store';

const $accounts = pipe(array(unknown()), nonEmpty());
const $walletConnectSession = object({
  expiry: number(),
  namespaces: record(string(), unknown()),
});
const $walletConnectNamespace = object({ accounts: $accounts });
const $baseAccountStore = pipe(
  string(),
  parseJson(),
  object({ state: object({ account: object({ accounts: $accounts }) }) })
);

export async function hasWalletConnectSession(walletId: string): Promise<boolean> {
  const sessions = await walletKeyValueStorage(walletId).getItem<unknown>(
    `${WALLETCONNECT_SESSION_KEY_PREFIX}${walletId}${WALLETCONNECT_SESSION_KEY_SUFFIX}`
  );
  return Array.isArray(sessions) && sessions.some(isLiveEvmSession);
}

export async function hasCoinbaseWalletSession(): Promise<boolean> {
  return !!safeStorage.getItem(COINBASE_WALLET_SIGNER_TYPE_KEY);
}

export async function hasBaseAccountSession(): Promise<boolean> {
  return is($baseAccountStore, safeStorage.getItem(BASE_ACCOUNT_STORE_KEY));
}

function isLiveEvmSession(session: unknown): boolean {
  return (
    is($walletConnectSession, session) &&
    session.expiry * 1000 > Date.now() &&
    Object.entries(session.namespaces).some(
      ([key, namespace]) => isEvmNamespaceKey(key) && is($walletConnectNamespace, namespace)
    )
  );
}

function isEvmNamespaceKey(key: string): boolean {
  return key === 'eip155' || key.startsWith('eip155:');
}
