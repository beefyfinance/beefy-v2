import type { BeefyLayerZeroV2BridgeConfig } from '../../config-types.ts';
import { CommonBridgeProvider } from './CommonBridgeProvider.ts';

export class LayerZeroV2Provider extends CommonBridgeProvider<BeefyLayerZeroV2BridgeConfig> {
  public readonly id = 'layer-zero-v2';
}
