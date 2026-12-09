import type { MinterConfig } from '../apis/config-types.ts';
import type { ChainEntity } from './chain.ts';

export type MinterEntity = MinterConfig & {
  chainId: ChainEntity['id'];
};
