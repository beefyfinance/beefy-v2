import type { AmmEntity, AmmEntitySolidly } from '../../../../entities/zap.ts';
import type { IComposableStrategy, IComposableStrategyStatic } from '../IStrategy.ts';
import type { SolidlyStrategyConfig } from '../strategy-configs.ts';
import { UniswapLikeStrategy } from '../UniswapLikeStrategy.ts';

const strategyId = 'solidly';
type StrategyId = typeof strategyId;

class SolidlyStrategyImpl
  extends UniswapLikeStrategy<AmmEntitySolidly, SolidlyStrategyConfig>
  implements IComposableStrategy<StrategyId>
{
  public static readonly id = strategyId;
  public static readonly composable = true;
  public readonly id = strategyId;

  protected isAmmType(amm: AmmEntity): amm is AmmEntitySolidly {
    return amm.type === 'solidly';
  }
}

export const SolidlyStrategy = SolidlyStrategyImpl satisfies IComposableStrategyStatic<StrategyId>;
