import { useEffect, useState } from 'react';
import { useResizeDetector } from 'react-resize-detector';

export function useIsOverflowingHorizontally<T extends HTMLElement>() {
  const [isOverflowing, setIsOverflowing] = useState(false);
  const { width, ref } = useResizeDetector<T>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: width is the re-measure trigger
  useEffect(() => {
    if (!ref.current) return;

    setIsOverflowing(ref.current.scrollWidth > ref.current.offsetWidth);
  }, [width, ref]);

  return { isOverflowing, ref };
}
