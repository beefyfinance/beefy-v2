import { type PointerEvent, useCallback, useMemo, useRef } from 'react';
import { prefersReducedMotion } from '../../helpers/motion.ts';

const CLOSE_FRACTION = 0.25;
const FLICK_PX_PER_MS = 0.5;
const RETURN_TRANSITION = 'transform 200ms ease-out';
const DRAG_START_SELECTOR = '[data-drawer-handle], [data-drag-handle]';
const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea';

type Sample = { y: number; time: number };

type Drag = {
  pointerId: number;
  startY: number;
  previous: Sample;
  last: Sample;
};

function startsDrag(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(DRAG_START_SELECTOR) !== null &&
    target.closest(INTERACTIVE_SELECTOR) === null
  );
}

export function useSwipeToClose<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  const drag = useRef<Drag | undefined>(undefined);

  const onPointerDown = useCallback((event: PointerEvent<T>) => {
    const sheet = ref.current;
    if (!sheet || !startsDrag(event.target)) {
      return;
    }
    const sample = { y: event.clientY, time: performance.now() };
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      previous: sample,
      last: sample,
    };
    sheet.setPointerCapture?.(event.pointerId);
    sheet.style.transition = 'none';
  }, []);

  const onPointerMove = useCallback((event: PointerEvent<T>) => {
    const sheet = ref.current;
    const current = drag.current;
    if (!sheet || current?.pointerId !== event.pointerId) {
      return;
    }
    current.previous = current.last;
    current.last = { y: event.clientY, time: performance.now() };
    sheet.style.transform = `translateY(${Math.max(0, event.clientY - current.startY)}px)`;
  }, []);

  const endDrag = useCallback(
    (event: PointerEvent<T>, release: boolean) => {
      const sheet = ref.current;
      const current = drag.current;
      if (!sheet || current?.pointerId !== event.pointerId) {
        return;
      }
      drag.current = undefined;
      const distance = current.last.y - current.startY;
      const elapsed = current.last.time - current.previous.time;
      const velocity = elapsed > 0 ? (current.last.y - current.previous.y) / elapsed : 0;
      if (
        release &&
        (distance > sheet.offsetHeight * CLOSE_FRACTION || velocity > FLICK_PX_PER_MS)
      ) {
        onClose();
        return;
      }
      sheet.style.transition = prefersReducedMotion() ? 'none' : RETURN_TRANSITION;
      sheet.style.transform = '';
    },
    [onClose]
  );

  const onPointerUp = useCallback((event: PointerEvent<T>) => endDrag(event, true), [endDrag]);
  const onPointerCancel = useCallback((event: PointerEvent<T>) => endDrag(event, false), [endDrag]);

  const handlers = useMemo(
    () => ({ onPointerDown, onPointerMove, onPointerUp, onPointerCancel }),
    [onPointerDown, onPointerMove, onPointerUp, onPointerCancel]
  );

  return { ref, handlers };
}
