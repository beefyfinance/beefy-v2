import { useMergeRefs } from '@floating-ui/react';
import { memo, type ReactNode, type Ref, type RefObject, useLayoutEffect, useRef } from 'react';
import type { CssStyles } from '#styles/css';
import { styled } from '#styles/jsx';

export type ScrollableSizing = 'fill' | 'content';

export type ScrollableBackground = 'content' | 'content.dark' | 'content.darkest';

export type ScrollableProps = {
  children: ReactNode;
  sizing?: ScrollableSizing;
  background?: ScrollableBackground;
  css?: CssStyles;
  hideShadows?: boolean;
  viewRef?: Ref<HTMLDivElement>;
};

const SHADOW_DISTANCE = 20;

function setShadowOpacity(ref: RefObject<HTMLDivElement | null>, distance: number) {
  if (ref.current) {
    const clamped = Math.max(0, Math.min(distance, SHADOW_DISTANCE));
    ref.current.style.opacity = String(clamped / SHADOW_DISTANCE);
  }
}

export const Scrollable = memo(function Scrollable({
  children,
  css: cssProp,
  sizing = 'fill',
  background = 'content',
  hideShadows = false,
  viewRef: externalViewRef,
}: ScrollableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const mergedViewRef = useMergeRefs([viewRef, externalViewRef]);
  const topShadowRef = useRef<HTMLDivElement>(null);
  const bottomShadowRef = useRef<HTMLDivElement>(null);
  const leftShadowRef = useRef<HTMLDivElement>(null);
  const rightShadowRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const view = viewRef.current;
    if (!container || !view || hideShadows) {
      return;
    }

    const update = () => {
      const {
        scrollTop,
        scrollHeight,
        clientHeight,
        scrollLeft,
        scrollWidth,
        clientWidth,
        offsetWidth,
        offsetHeight,
      } = view;
      container.style.setProperty('--scrollable-scrollbar-width', `${offsetWidth - clientWidth}px`);
      container.style.setProperty(
        '--scrollable-scrollbar-height',
        `${offsetHeight - clientHeight}px`
      );
      setShadowOpacity(topShadowRef, scrollTop);
      setShadowOpacity(bottomShadowRef, scrollHeight - clientHeight - scrollTop);
      setShadowOpacity(leftShadowRef, scrollLeft);
      setShadowOpacity(rightShadowRef, scrollWidth - clientWidth - scrollLeft);
    };

    const resizeObserver = new ResizeObserver(update);
    const observeContent = () => {
      resizeObserver.disconnect();
      resizeObserver.observe(view);
      for (const child of view.children) {
        resizeObserver.observe(child);
      }
    };
    const mutationObserver = new MutationObserver(observeContent);

    observeContent();
    mutationObserver.observe(view, { childList: true });
    view.addEventListener('scroll', update, { passive: true });
    update();

    return () => {
      view.removeEventListener('scroll', update);
      mutationObserver.disconnect();
      resizeObserver.disconnect();
    };
  }, [hideShadows]);

  return (
    <Container ref={containerRef} sizing={sizing} surface={background} css={cssProp}>
      <View ref={mergedViewRef} sizing={sizing} surface={background} className="scrollbar">
        {children}
      </View>
      {!hideShadows && (
        <>
          <Shadow ref={topShadowRef} edge="top" />
          <Shadow ref={bottomShadowRef} edge="bottom" />
          <Shadow ref={leftShadowRef} edge="left" />
          <Shadow ref={rightShadowRef} edge="right" />
        </>
      )}
    </Container>
  );
});

const Container = styled('div', {
  base: {
    position: 'relative',
  },
  variants: {
    sizing: {
      fill: {
        flexGrow: '1',
        height: '100%',
      },
      content: {
        display: 'flex',
        flexDirection: 'column',
        minHeight: '0',
      },
    },
    surface: {
      content: {
        '--scrollable-shadow-color': 'colors.background.content',
      },
      'content.dark': {
        '--scrollable-shadow-color': 'colors.background.content.dark',
      },
      'content.darkest': {
        '--scrollable-shadow-color': 'colors.background.content.darkest',
      },
    },
  },
});

const View = styled('div', {
  base: {
    overflow: 'auto',
  },
  variants: {
    sizing: {
      fill: {
        position: 'absolute',
        inset: '0',
      },
      content: {
        position: 'relative',
        flex: '1 1 auto',
        minHeight: '0',
      },
    },
    surface: {
      content: {},
      'content.dark': {
        scrollbarColor: '{colors.background.content.light} {colors.scrollbar.track}',
      },
      'content.darkest': {},
    },
  },
});

const Shadow = styled('div', {
  base: {
    position: 'absolute',
    pointerEvents: 'none',
    transition: 'opacity 0.2s linear',
    opacity: '0',
  },
  variants: {
    edge: {
      top: {
        left: '0',
        right: 'var(--scrollable-scrollbar-width, 0px)',
        top: '0',
        height: '80',
        background: 'linear-gradient(0deg, transparent 0%, var(--scrollable-shadow-color) 100%)',
      },
      bottom: {
        left: '0',
        right: 'var(--scrollable-scrollbar-width, 0px)',
        bottom: 'var(--scrollable-scrollbar-height, 0px)',
        height: '80',
        background: 'linear-gradient(180deg, transparent 0%, var(--scrollable-shadow-color) 100%)',
      },
      left: {
        top: '0',
        bottom: 'var(--scrollable-scrollbar-height, 0px)',
        left: '0',
        width: '80',
        background: 'linear-gradient(270deg, transparent 0%, var(--scrollable-shadow-color) 100%)',
      },
      right: {
        top: '0',
        bottom: 'var(--scrollable-scrollbar-height, 0px)',
        right: 'var(--scrollable-scrollbar-width, 0px)',
        width: '80',
        background: 'linear-gradient(90deg, transparent 0%, var(--scrollable-shadow-color) 100%)',
      },
    },
  },
});
