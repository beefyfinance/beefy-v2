import type { WalletDefinition } from '../registry-types.ts';
import { BASE_ACCOUNT, COINBASE_WALLET } from './popup.ts';
import {
  WC_BINANCE,
  WC_BITGET,
  WC_CDC,
  WC_CORE,
  WC_FIREBLOCKS,
  WC_GENERIC,
  WC_METAMASK,
  WC_OKX,
  WC_RABBY,
  WC_SAFE,
  WC_TRUST,
} from './wallet-connect.ts';

export const WALLET_DEFINITIONS: readonly WalletDefinition[] = [
  WC_GENERIC,
  BASE_ACCOUNT,
  COINBASE_WALLET,
  WC_FIREBLOCKS,
  WC_METAMASK,
  WC_TRUST,
  WC_CDC,
  WC_OKX,
  WC_BINANCE,
  WC_BITGET,
  WC_RABBY,
  WC_CORE,
  WC_SAFE,
];
