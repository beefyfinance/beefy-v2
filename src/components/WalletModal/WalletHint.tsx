import { memo, type ReactNode } from 'react';
import { styled } from '#styles/jsx';
import InfoIcon from '../../images/icons/mui/InfoOutlined.svg?react';

export type WalletHintProps = {
  children: ReactNode;
};

export const WalletHint = memo(function WalletHint({ children }: WalletHintProps) {
  return (
    <Hint>
      <InfoIcon aria-hidden={true} />
      <span>{children}</span>
    </Hint>
  );
});

const Hint = styled('p', {
  base: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    width: '100%',
    padding: '12px 14px',
    borderRadius: '8px',
    textStyle: 'body.md',
    textAlign: 'left',
    color: 'text.middle',
    backgroundColor: 'background.content',
    '& svg': {
      flexShrink: 0,
      width: '20px',
      height: '20px',
      color: 'text.dark',
    },
  },
});
