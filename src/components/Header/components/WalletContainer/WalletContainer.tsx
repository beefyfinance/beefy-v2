import { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import {
  askForWalletConnection,
  doDisconnectWallet,
} from '../../../../features/data/actions/wallet.ts';
import { useResolveAddress } from '../../../../features/data/hooks/resolver.ts';
import { isFulfilledStatus } from '../../../../features/data/reducers/wallet/resolver-types.ts';
import { selectHasWalletInitialized } from '../../../../features/data/selectors/data-loader/wallet.ts';
import { selectLoaderStatus } from '../../../../features/data/selectors/data-loader-helpers.ts';
import {
  selectCurrentChainId,
  selectIsBalanceHidden,
  selectIsUnsupportedChain,
  selectIsWalletConnected,
  selectIsWalletReconnecting,
  selectWalletAddress,
} from '../../../../features/data/selectors/wallet.ts';
import { useAppDispatch, useAppSelector } from '../../../../features/data/store/hooks.ts';
import { formatAddressShort, formatDomain } from '../../../../helpers/format.ts';
import { getNetworkSrc } from '../../../../helpers/networkSrc.ts';
import iconUnsupportedChain from '../../../../images/icons/navigation/unsuported-chain.svg';
import { WalletButton } from './WalletButton.tsx';

const WalletContainer = memo(function WalletContainer() {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();
  const isWalletConnected = useAppSelector(selectIsWalletConnected);
  const walletAddress = useAppSelector(selectWalletAddress);
  const walletInitialized = useAppSelector(selectHasWalletInitialized);
  const blurred = useAppSelector(selectIsBalanceHidden);
  const resolverStatus = useResolveAddress(walletAddress);
  const currentChainId = useAppSelector(selectCurrentChainId);
  const isUnsupportedChain = useAppSelector(selectIsUnsupportedChain);
  const isReconnecting = useAppSelector(selectIsWalletReconnecting);
  const isWalletKnown = !!walletAddress;
  const showReconnecting = isReconnecting && !isWalletConnected;
  const status = useAppSelector(selectLoaderStatus);

  const handleWalletConnect = useCallback(() => {
    if (isWalletConnected) {
      dispatch(doDisconnectWallet());
    } else {
      dispatch(askForWalletConnection());
    }
  }, [dispatch, isWalletConnected]);

  const label = useMemo(() => {
    if (showReconnecting) {
      return t('WalletModal-Reconnecting');
    }
    if (!walletInitialized || !walletAddress) {
      return t('Network-ConnectWallet');
    }
    if (isFulfilledStatus(resolverStatus)) {
      return formatDomain(resolverStatus.value);
    }
    return formatAddressShort(walletAddress);
  }, [showReconnecting, walletInitialized, walletAddress, resolverStatus, t]);

  return (
    <WalletButton
      initializing={!walletInitialized}
      connected={isWalletConnected}
      known={isWalletKnown}
      error={status.rejected}
      onClick={handleWalletConnect}
      disabled={!walletInitialized}
    >
      <Address blurred={isWalletKnown && blurred && !showReconnecting}>{label}</Address>
      {isUnsupportedChain ? (
        <ChainIcon height={20} width={20} alt="" src={iconUnsupportedChain} />
      ) : currentChainId ? (
        <ChainIcon
          height={20}
          width={20}
          alt={currentChainId}
          src={getNetworkSrc(currentChainId)}
        />
      ) : null}
    </WalletButton>
  );
});

const ChainIcon = styled('img', {
  base: {
    display: 'flex',
    alignItems: 'center',
    textDecoration: 'none',
    flexShrink: 0,
    height: '20px',
    width: '20px',
  },
});

const Address = styled('div', {
  base: {
    flexShrink: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  variants: {
    blurred: {
      true: {
        filter: 'blur(0.5rem)',
      },
    },
  },
});

// biome-ignore lint/style/noDefaultExport: default export required for React.lazy()
export default WalletContainer;
