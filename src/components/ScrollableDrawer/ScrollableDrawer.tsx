import { type FC, memo, type ReactNode } from 'react';
import { type CssStyles, css } from '#styles/css';
import { styled } from '#styles/jsx';
import { Drawer } from '../Modal/Drawer.tsx';
import { Scrollable } from '../Scrollable/Scrollable.tsx';

interface ContentComponents {
  css?: CssStyles;
}

interface ScrollabeDrawerProps {
  open: boolean;
  onClose: () => void;
  mainChildren: ReactNode;
  footerChildren: ReactNode;

  hideShadow?: boolean;
  mobileSpacingSize?: number;
  MainComponent?: FC<ContentComponents>;
  LayoutComponent?: FC<ContentComponents>;
  FooterComponent?: FC<ContentComponents>;
}

export const ScrollableDrawer = memo<ScrollabeDrawerProps>(function ScrollableDrawer({
  open,
  onClose,
  mainChildren,
  footerChildren,
  hideShadow,
  mobileSpacingSize = 28,
  MainComponent = Main,
  LayoutComponent = Layout,
  FooterComponent = Footer,
}) {
  return (
    <Drawer layer={1} open={open} onClose={onClose} position="bottom">
      <LayoutComponent>
        <Scrollable
          sizing="content"
          background="content.darkest"
          css={styles.scrollable}
          hideShadows={hideShadow}
        >
          <MainComponent>
            {mainChildren}
            {mobileSpacingSize > 0 && (
              <MobileSpacing style={{ height: `${mobileSpacingSize}px` }} />
            )}
          </MainComponent>
        </Scrollable>
        <FooterComponent>{footerChildren}</FooterComponent>
      </LayoutComponent>
    </Drawer>
  );
});

const styles = {
  scrollable: css.raw({
    flex: '1 1 auto',
  }),
};

// biome-ignore lint/style/useComponentExportOnlyModules: styled() returns a component
export const Layout = styled('div', {
  base: {
    backgroundColor: 'background.content.darkest',
    height: '100dvh',
    width: '100vw',
    display: 'flex',
    flexDirection: 'column',
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
  },
});

// biome-ignore lint/style/useComponentExportOnlyModules: styled() returns a component
export const Main = styled('div', {
  base: {
    position: 'relative',
  },
});

// biome-ignore lint/style/useComponentExportOnlyModules: styled() returns a component
export const Footer = styled('div', {
  base: {
    display: 'flex',
    alignItems: 'center',
    padding: '0px 20px 24px 20px',
    gap: '12px',
    justifyContent: 'space-between',
  },
});

const MobileSpacing = styled('div', {
  base: {},
});
