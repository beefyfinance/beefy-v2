import { memo } from 'react';
import { styled } from '#styles/jsx';
import { RiskItem } from './RiskItem.tsx';

type RiskListProps = {
  risks: string[];
  mode: 'passed' | 'failed';
};

export const RiskList = memo(function RiskList({ risks, mode }: RiskListProps) {
  return (
    <List>
      {risks.map(risk => (
        <RiskItem key={risk} risk={risk} mode={mode} />
      ))}
    </List>
  );
});

const List = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
});
