import { type ComponentType, memo, Suspense } from 'react';
import { selectWalletModal } from '../../features/data/selectors/wallet.ts';
import { useAppSelector } from '../../features/data/store/hooks.ts';

export type WalletModalLoaderProps = {
  component: ComponentType;
};

export const WalletModalLoader = memo(function WalletModalLoader({
  component: WalletModal,
}: WalletModalLoaderProps) {
  const isOpen = useAppSelector(state => selectWalletModal(state).step !== 'closed');

  if (!isOpen) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <WalletModal />
    </Suspense>
  );
});
