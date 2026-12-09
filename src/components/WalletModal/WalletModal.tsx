import { memo, useCallback } from 'react';
import { walletModalClose } from '../../features/data/actions/wallet.ts';
import { selectWalletModal } from '../../features/data/selectors/wallet.ts';
import { useAppDispatch, useAppSelector } from '../../features/data/store/hooks.ts';
import { useBreakpoint } from '../../hooks/useBreakpoint.ts';
import { Drawer } from '../Modal/Drawer.tsx';
import { WalletDialog } from './WalletDialog.tsx';

const WalletModal = memo(function WalletModal() {
  const dispatch = useAppDispatch();
  const isOpen = useAppSelector(state => selectWalletModal(state).step !== 'closed');
  const isDesktop = useBreakpoint({ from: 'sm' });

  const handleClose = useCallback(() => {
    dispatch(walletModalClose());
  }, [dispatch]);

  return (
    <Drawer
      open={isOpen}
      onClose={handleClose}
      layer={2}
      position={isDesktop ? 'center' : 'bottom'}
      swipeToClose={!isDesktop}
    >
      <WalletDialog />
    </Drawer>
  );
});

// biome-ignore lint/style/noDefaultExport: default export required for React.lazy()
export default WalletModal;
