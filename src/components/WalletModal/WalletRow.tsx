import { memo, type RefObject, useCallback } from 'react';
import { type TFunction, useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { walletConnectTo } from '../../features/data/actions/wallet.ts';
import type { PlatformKind } from '../../features/data/apis/wallet/platform.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import { useAppDispatch } from '../../features/data/store/hooks.ts';
import ExternalLinkIcon from '../../images/icons/external-link.svg?react';
import ChevronRight from '../../images/icons/mui/ChevronRight.svg?react';
import { anyWalletKey } from './wallet-strings.ts';

export type WalletRowKind = 'last-used' | 'detected' | 'other';

export type WalletRowProps = {
  option: WalletOption;
  kind: WalletRowKind;
  declined: boolean;
  platform: PlatformKind;
  buttonRef?: RefObject<HTMLButtonElement>;
};

export const WalletRow = memo(function WalletRow({
  option,
  kind,
  declined,
  platform,
  buttonRef,
}: WalletRowProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const install = kind !== 'last-used' && !option.installed ? option.install[0] : undefined;

  const handleClick = useCallback(() => {
    dispatch(walletConnectTo({ walletId: option.id }));
  }, [dispatch, option.id]);

  return (
    <li>
      <Card kind={kind}>
        <RowButton ref={buttonRef} type="button" withInstall={!!install} onClick={handleClick}>
          <RowIcon src={option.icon} alt="" width={36} height={36} />
          <RowText>
            <RowName>{option.name}</RowName>
            <RowSubtitle>{subtitle(t, option, platform)}</RowSubtitle>
          </RowText>
          {declined ? (
            <DeclinedLabel>{t('WalletModal-Declined')}</DeclinedLabel>
          ) : kind === 'last-used' ? (
            <LastUsedPill>{t('WalletModal-LastUsed')}</LastUsedPill>
          ) : kind === 'detected' ? (
            <DetectedLabel>
              <DetectedDot />
              {t('WalletModal-Detected')}
            </DetectedLabel>
          ) : (
            !install && <Chevron aria-hidden={true} />
          )}
        </RowButton>
        {install && (
          <InstallLink href={install.url} target="_blank" rel="noopener noreferrer">
            {t('WalletModal-Install')}
            <ExternalLinkIcon aria-hidden={true} />
          </InstallLink>
        )}
      </Card>
    </li>
  );
});

function subtitle(
  t: TFunction,
  { connect, name, anyWallet }: WalletOption,
  platform: PlatformKind
): string {
  switch (connect) {
    case 'external':
      return t('WalletModal-Via-external');
    case 'popup':
      return t(`WalletModal-Via-popup-${platform}`);
    default:
      return t(anyWalletKey(`WalletModal-Via-${connect}`, anyWallet), { wallet: name });
  }
}

const Card = styled('div', {
  base: {
    display: 'flex',
    alignItems: 'stretch',
    borderRadius: '8px',
    borderWidth: '1px',
    borderStyle: 'solid',
  },
  variants: {
    kind: {
      'last-used': {
        borderColor: 'green.40',
        backgroundColor: 'background.content',
      },
      detected: {
        borderColor: 'background.border',
        backgroundColor: 'background.content',
      },
      other: {
        borderColor: 'background.content.light',
        backgroundColor: 'transparent',
      },
    },
  },
});

const RowButton = styled('button', {
  base: {
    _focusVisible: {
      outline: 'solid 2px',
      outlineColor: 'green.40',
      outlineOffset: 0,
    },
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flex: '1 1 auto',
    minWidth: 0,
    justifyContent: 'flex-start',
    minHeight: '60px',
    padding: '10px 12px',
    textAlign: 'left',
    color: 'text.light',
    borderRadius: '7px',
    cursor: 'pointer',
    _hover: {
      backgroundColor: 'background.content.light',
    },
  },
  variants: {
    withInstall: {
      true: {
        borderTopRightRadius: 0,
        borderBottomRightRadius: 0,
      },
    },
  },
});

const RowIcon = styled('img', {
  base: {
    flexShrink: 0,
    width: '36px',
    height: '36px',
    borderRadius: '10px',
  },
});

const RowText = styled('span', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    flex: '1 1 auto',
    minWidth: 0,
  },
});

const RowName = styled('span', {
  base: {
    textStyle: 'body.medium',
    color: 'text.light',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
});

const RowSubtitle = styled('span', {
  base: {
    textStyle: 'body.sm',
    color: 'text.dark',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
});

const LastUsedPill = styled('span', {
  base: {
    flexShrink: 0,
    padding: '2px 8px',
    borderRadius: '4px',
    textStyle: 'body.sm.medium',
    color: 'status.ready.text',
    backgroundColor: 'status.ready.background',
  },
});

const DetectedLabel = styled('span', {
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    flexShrink: 0,
    textStyle: 'body.sm.medium',
    color: 'indicators.success.fg',
  },
});

const DetectedDot = styled('span', {
  base: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    backgroundColor: 'indicators.success.fg',
  },
});

const DeclinedLabel = styled('span', {
  base: {
    flexShrink: 0,
    textStyle: 'body.sm.medium',
    color: 'text.warning',
  },
});

const Chevron = styled(ChevronRight, {
  base: {
    flexShrink: 0,
    width: '20px',
    height: '20px',
    color: 'text.dark',
  },
});

const InstallLink = styled('a', {
  base: {
    _focusVisible: {
      outline: 'solid 2px',
      outlineColor: 'green.40',
      outlineOffset: 0,
    },
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    flexShrink: 0,
    paddingInline: '12px',
    textStyle: 'body.sm.medium',
    color: 'text.middle',
    textDecoration: 'none',
    borderTopRightRadius: '7px',
    borderBottomRightRadius: '7px',
    borderLeftWidth: '1px',
    borderLeftStyle: 'solid',
    borderLeftColor: 'background.content.light',
    _hover: {
      color: 'text.light',
      backgroundColor: 'background.content.light',
    },
    '& svg': {
      width: '14px',
      height: '14px',
    },
  },
});
