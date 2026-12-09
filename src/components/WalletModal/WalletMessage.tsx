import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';

export type WalletMessageProps = {
  detail: string | undefined;
  open: boolean;
};

export const WalletMessage = memo(function WalletMessage({ detail, open }: WalletMessageProps) {
  const { t } = useTranslation();

  if (!detail) {
    return null;
  }

  return (
    <Details open={open}>
      <Summary>{t('WalletModal-WalletMessage')}</Summary>
      <Code>{detail}</Code>
    </Details>
  );
});

const Details = styled('details', {
  base: {
    width: '100%',
    textAlign: 'left',
  },
});

const Summary = styled('summary', {
  base: {
    _focusVisible: {
      outline: 'solid 2px',
      outlineColor: 'green.40',
      outlineOffset: '2px',
    },
    display: 'list-item',
    paddingBlock: '11px',
    textStyle: 'body.md',
    color: 'text.middle',
    cursor: 'pointer',
    _hover: {
      color: 'text.light',
    },
  },
});

const Code = styled('pre', {
  base: {
    margin: 0,
    padding: '12px',
    borderRadius: '8px',
    textStyle: 'body.sm',
    fontFamily: 'monospace',
    color: 'text.middle',
    backgroundColor: 'background.content.darkest',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
});
