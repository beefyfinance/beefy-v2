// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Drawer, type DrawerProps } from './Drawer.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SHEET_HEIGHT = 400;

let root: Root | undefined;
let container: HTMLDivElement | undefined;
let now = 0;

beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.restoreAllMocks();
});

async function render(props: Partial<DrawerProps> = {}) {
  const onClose = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <Drawer open={true} onClose={onClose} position="bottom" swipeToClose={true} {...props}>
        <div data-drag-handle="">
          <button type="button">Close</button>
        </div>
        <div data-testid="content">content</div>
      </Drawer>
    );
  });
  const handle = document.querySelector('[data-drawer-handle]');
  const sheet = document.querySelector('[data-testid="content"]')?.parentElement ?? null;
  if (sheet) {
    Object.defineProperty(sheet, 'offsetHeight', { configurable: true, value: SHEET_HEIGHT });
  }
  return { onClose, handle, sheet };
}

function pointer(type: string, target: Element | null | undefined, clientY: number) {
  if (!target) {
    throw new Error(`nothing to send ${type} to`);
  }
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, clientY, pointerId: 1, button: 0 })
    );
  });
}

function drag(target: Element | null | undefined, steps: Array<[time: number, y: number]>) {
  const [[startTime, startY], ...moves] = steps;
  now = startTime;
  pointer('pointerdown', target, startY);
  for (const [time, y] of moves) {
    now = time;
    pointer('pointermove', target, y);
  }
  const [endTime, endY] = steps[steps.length - 1];
  now = endTime;
  pointer('pointerup', target, endY);
}

describe('Drawer', () => {
  it('has no handle without swipeToClose', async () => {
    const { handle } = await render({ swipeToClose: false });

    expect(handle).toBeNull();
  });

  it('shows a handle hidden from assistive technology that cannot take focus', async () => {
    const { handle } = await render();

    expect(handle?.getAttribute('aria-hidden')).toBe('true');
    expect(handle?.hasAttribute('tabindex')).toBe(false);
  });

  it('follows a downward drag on the handle', async () => {
    const { handle, sheet } = await render();

    now = 0;
    pointer('pointerdown', handle, 100);
    now = 500;
    pointer('pointermove', handle, 160);

    expect(sheet?.style.transform).toBe('translateY(60px)');
  });

  it('does not follow an upward drag', async () => {
    const { handle, sheet } = await render();

    now = 0;
    pointer('pointerdown', handle, 100);
    now = 500;
    pointer('pointermove', handle, 40);

    expect(sheet?.style.transform).toBe('translateY(0px)');
  });

  it('closes when released past a quarter of the sheet height', async () => {
    const { handle, onClose } = await render();

    drag(handle, [
      [0, 100],
      [500, 150],
      [1000, 201],
    ]);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('returns to place when released before a quarter of the sheet height', async () => {
    const { handle, sheet, onClose } = await render();

    drag(handle, [
      [0, 100],
      [500, 150],
      [1000, 199],
    ]);

    expect(onClose).not.toHaveBeenCalled();
    expect(sheet?.style.transform).toBe('');
  });

  it('closes after a fast downward flick', async () => {
    const { handle, onClose } = await render();

    drag(handle, [
      [0, 100],
      [500, 110],
      [520, 140],
    ]);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('can be dragged from an element marked as a drag handle', async () => {
    const { sheet, onClose } = await render();
    const header = document.querySelector('[data-drag-handle]');

    drag(header, [
      [0, 100],
      [1000, 300],
    ]);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sheet).not.toBeNull();
  });

  it('does not drag from a button inside a drag handle', async () => {
    const { sheet, onClose } = await render();
    const button = document.querySelector('[data-drag-handle] button');

    now = 0;
    pointer('pointerdown', button, 100);
    now = 1000;
    pointer('pointermove', button, 300);

    expect(sheet?.style.transform).toBe('');
    pointer('pointerup', button, 300);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not drag from the content', async () => {
    const { sheet, onClose } = await render();
    const content = document.querySelector('[data-testid="content"]');

    drag(content, [
      [0, 100],
      [1000, 300],
    ]);

    expect(sheet?.style.transform).toBe('');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('returns to place without animation when reduced motion is preferred', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      query =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
        }) as MediaQueryList
    );
    const { handle, sheet } = await render();

    now = 0;
    pointer('pointerdown', handle, 100);
    now = 1000;
    pointer('pointermove', handle, 150);
    pointer('pointerup', handle, 150);

    expect(sheet?.style.transition).toBe('none');
  });

  it('animates the return to place otherwise', async () => {
    const { handle, sheet } = await render();

    now = 0;
    pointer('pointerdown', handle, 100);
    now = 1000;
    pointer('pointermove', handle, 150);
    pointer('pointerup', handle, 150);

    expect(sheet?.style.transition).toMatch(/^transform /);
  });
});
