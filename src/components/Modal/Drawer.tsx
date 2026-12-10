import { memo, type ReactNode } from 'react';
import { styled } from '#styles/jsx';
import { Dialog, type DialogVariantProps } from './Dialog.tsx';
import { Overlay } from './Overlay.tsx';
import { useSwipeToClose } from './useSwipeToClose.ts';

export type DrawerProps = {
  children: ReactNode;
  open: boolean;
  onClose: () => void;
  position?: DialogVariantProps['position'];
  layer?: 0 | 1 | 2;
  scrollable?: boolean;
  swipeToClose?: boolean;
};

export const Drawer = memo<DrawerProps>(function Drawer({
  open,
  children,
  position = 'right',
  swipeToClose = false,
  ...rest
}) {
  if (!open) {
    return null;
  }

  return (
    <Overlay {...rest}>
      {swipeToClose ? (
        <SwipeDialog onClose={rest.onClose} scrollable={rest.scrollable} position={position}>
          {children}
        </SwipeDialog>
      ) : (
        <Dialog scrollable={rest.scrollable} position={position}>
          {children}
        </Dialog>
      )}
    </Overlay>
  );
});

type SwipeDialogProps = DialogVariantProps & {
  children: ReactNode;
  onClose: () => void;
};

const SwipeDialog = memo(function SwipeDialog({
  children,
  onClose,
  ...variants
}: SwipeDialogProps) {
  const { ref, handlers } = useSwipeToClose<HTMLDivElement>(onClose);

  return (
    <Dialog ref={ref} {...variants} {...handlers}>
      <HandleArea data-drawer-handle="" aria-hidden="true">
        <HandleBar />
      </HandleArea>
      {children}
    </Dialog>
  );
});

const HandleArea = styled('div', {
  base: {
    position: 'absolute',
    top: 0,
    insetInline: 0,
    width: 'fit-content',
    marginInline: 'auto',
    padding: '8px 24px',
    touchAction: 'none',
    cursor: 'grab',
  },
});

const HandleBar = styled('div', {
  base: {
    width: '40px',
    height: '5px',
    borderRadius: '3px',
    backgroundColor: 'background.border',
  },
});
