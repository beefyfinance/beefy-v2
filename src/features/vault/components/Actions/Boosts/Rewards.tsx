import type BigNumber from 'bignumber.js';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { TokenAmount } from '../../../../../components/TokenAmount/TokenAmount.tsx';
import { TokenImageFromEntity } from '../../../../../components/TokenImage/TokenImage.tsx';
import { BIG_ZERO } from '../../../../../helpers/big-number.ts';
import { formatLargePercent, formatLargeUsdAtPrice } from '../../../../../helpers/format.ts';
import type { BoostRewardContractData } from '../../../../data/apis/contract-data/contract-data-types.ts';
import { selectTokenPriceByAddress } from '../../../../data/selectors/tokens.ts';
import { useAppSelector } from '../../../../data/store/hooks.ts';

export type Reward = BoostRewardContractData & {
  pending: BigNumber;
  active: boolean;
  apr: number;
};

export type RewardsProps = {
  isInBoost: boolean;
  rewards: Reward[];
};

export const Rewards = memo(function Rewards({ isInBoost, rewards }: RewardsProps) {
  const { t } = useTranslation();

  return (
    <Value>
      <Label>{t('Boost-Rewards')}</Label>
      <RewardsContainer>
        {rewards.map(reward => (
          <Amount key={reward.token.address}>
            {isInBoost && <TokenAmount amount={reward.pending} decimals={reward.token.decimals} />}
            {reward.token.symbol}
            <TokenImageFromEntity token={reward.token} size={24} />
            <Reward reward={reward} apr={reward.apr} />
          </Amount>
        ))}
      </RewardsContainer>
    </Value>
  );
});

const Reward = memo(function Reward({ reward, apr }: { reward: Reward; apr: number }) {
  const { token, pending } = reward;
  const { t } = useTranslation();

  const price = useAppSelector(state =>
    selectTokenPriceByAddress(state, token.chainId, token.address)
  );

  const pendingUsd = useMemo(() => formatLargeUsdAtPrice(pending, price), [pending, price]);

  return (
    <RewardOrApy>
      {pending.gt(BIG_ZERO)
        ? pendingUsd
        : apr !== 0
          ? t('Boost-APR', { apr: formatLargePercent(apr) })
          : null}
    </RewardOrApy>
  );
});

const Value = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
});

const Label = styled('div', {
  base: {
    textStyle: 'subline.sm',
    color: 'text.dark',
  },
});

const Amount = styled('div', {
  base: {
    display: 'flex',
    gap: '4px',
    alignItems: 'center',
    textStyle: 'body.medium',
    color: 'text.middle',
  },
});

const RewardsContainer = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
});

const RewardOrApy = styled('div', {
  base: {
    marginLeft: 'auto',
  },
});
