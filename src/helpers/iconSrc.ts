import type { BridgeEntity } from '../features/data/entities/bridge.ts';
import { createGlobLoader } from './globLoader.ts';

const iconPathToUrl = import.meta.glob<string>('../images/icons/*.(svg|png)', {
  query: '?url',
  import: 'default',
  eager: true,
});

const keyToUrl = createGlobLoader(iconPathToUrl);

export function getIcon(id: BridgeEntity['id']) {
  return keyToUrl(id);
}
