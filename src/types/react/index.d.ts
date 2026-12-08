import type { ComponentProps, ComponentType, ReactElement, Ref, RefAttributes } from 'react';

declare module 'react' {
  function forwardRef<T, P = object>(
    render: (props: P, ref: Ref<T>) => ReactElement | null
  ): (props: P & RefAttributes<T>) => ReactElement | null;

  // biome-ignore lint/suspicious/noExplicitAny: same constraint as React's memo
  function memo<T extends ComponentType<any>>(
    Component: T,
    propsAreEqual?: (
      prevProps: Readonly<ComponentProps<T>>,
      nextProps: Readonly<ComponentProps<T>>
    ) => boolean
  ): T & { displayName?: string };
}
