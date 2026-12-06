import { createAction } from '@reduxjs/toolkit';
import { isObject, isPlainObject } from 'lodash-es';
import { safeStorage } from '../../../helpers/storage.ts';
import type { ChainConfig } from '../apis/config-types.ts';
import { getConfigApi } from '../apis/instances.ts';
import { rpcClientManager } from '../apis/rpc-contract/rpc-manager.ts';
import type { ChainEntity, ChainId } from '../entities/chain.ts';
import { createAppAsyncThunk } from '../utils/store-utils.ts';

export interface FulfilledPayload {
  chainConfigs: ChainConfig[];
  localRpcs: Partial<Record<ChainEntity['id'], string[]>>;
}

const RPCS_STORAGE_KEY = 'activeRpcsByChainId';

const fetchLocalStoredRpcs = (): Partial<Record<ChainEntity['id'], string[]>> => {
  try {
    const readStorage = safeStorage.getItem(RPCS_STORAGE_KEY);
    if (readStorage?.startsWith('{') && readStorage.endsWith('}')) {
      const parsedValues: unknown = JSON.parse(readStorage);
      if (
        isObject(parsedValues) &&
        Object.values(parsedValues).every(
          arr => Array.isArray(arr) && arr.every(elem => typeof elem === 'string')
        )
      ) {
        return parsedValues;
      }
    }
    safeStorage.setItem(RPCS_STORAGE_KEY, JSON.stringify({}));
  } catch {
    console.warn('Failed to read activeRpcsByChainId from localStorage');
  }

  return {};
};

const addLocalStoredRpcs = (chainId: ChainId, rpc: string) => {
  try {
    const readStorage = safeStorage.getItem(RPCS_STORAGE_KEY);
    const parsedValues = readStorage ? JSON.parse(readStorage) : {};
    if (isPlainObject(parsedValues)) {
      parsedValues[chainId] = [rpc];
      safeStorage.setItem(RPCS_STORAGE_KEY, JSON.stringify(parsedValues));
    }
  } catch {
    console.warn('Failed to write activeRpcsByChainId to localStorage');
  }
};

const removeLocalStoredRpcs = (chainId: ChainId) => {
  try {
    const readStorage = safeStorage.getItem(RPCS_STORAGE_KEY);
    const parsedValues = readStorage ? JSON.parse(readStorage) : {};
    if (isPlainObject(parsedValues)) {
      if (parsedValues[chainId]) {
        delete parsedValues[chainId];
        safeStorage.setItem(RPCS_STORAGE_KEY, JSON.stringify(parsedValues));
      }
    }
  } catch {
    console.warn('Failed to write activeRpcsByChainId to localStorage');
  }
};

export const fetchChainConfigs = createAppAsyncThunk<FulfilledPayload>(
  'chains/fetchChainConfigs',
  async () => {
    const api = await getConfigApi();
    const chainConfigs = await api.fetchChainConfigs();
    const localRpcs = fetchLocalStoredRpcs();
    for (const chain of chainConfigs) {
      rpcClientManager.setClients(chain, localRpcs[chain.id] || chain.rpc);
    }
    return { chainConfigs, localRpcs };
  }
);

export const updateActiveRpc = createAction(
  'updateActiveRpc',
  (chain: ChainEntity, rpcUrl: string) => {
    rpcClientManager.setClients(chain, [rpcUrl]);
    addLocalStoredRpcs(chain.id, rpcUrl);
    return {
      payload: { chainId: chain.id, rpcUrl },
    };
  }
);

export const restoreDefaultRpcsOnSingleChain = createAction(
  'restoreDefaultRpcsOnSingleChain',
  (chain: ChainEntity) => {
    rpcClientManager.setClients(chain, chain.rpc);
    removeLocalStoredRpcs(chain.id);
    return {
      payload: { chainId: chain.id },
    };
  }
);
