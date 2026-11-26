// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePointerDrag, type PointerDrag, type PointerDragOptions } from './usePointerDrag';
import { DRAGGING_CLASS } from './drag-select';
import { raiseTouchContextMenu } from '../android-input';

const platform = vi.hoisted(() => ({ android: false }));
vi.mock('../platform', () => ({
  get isAndroid() {
    return platform.android;
  },
}));

afterEach(() => {
  platform.android = false;
});

interface Handle {
  id: string;
}
type Target = { where: string };
type Plan = { moved: string };

let api: PointerDrag<Handle, Target> | null = null;
let root: Root | null = null;
let container: HTMLDivElement | null = null;

function Harness({ options }: { options: PointerDragOptions<Handle, Target, Plan> }) {
  api = usePointerDrag(options);
  return null;
}

function render(options: PointerDragOptions<Handle, Target, Plan>) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<StrictMode><Harness options={options} /></StrictMode>);
  });
}

function unmount() {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  api = null;
}

function pressEvent(x: number, y: number, button = 0, pointerType = 'mouse'): Parameters<PointerDrag<Handle, Target>['press']>[0] {
  const target = document.createElement('button');
  return { button, pointerType, pointerId: 1, clientX: x, clientY: y, target } as never;
}

function windowEvent(type: string, x: number, y: number) {
  const event = new Event(type) as Event & { clientX: number; clientY: number; pointerId: number };
  event.clientX = x;
  event.clientY = y;
  event.pointerId = 1;
  return event;
}

function fire(event: Event) {
  act(() => {
    window.dispatchEvent(event);
  });
}

function baseOptions(over: Partial<PointerDragOptions<Handle, Target, Plan>> = {}): PointerDragOptions<Handle, Target, Plan> {
  return {
    getKey: (handle) => handle.id,
    resolve: () => ({ where: 'target' }),
    plan: () => ({ moved: 'plan' }),
    onDrop: vi.fn(),
    ...over,
  };
}

beforeEach(() => {
  document.body.classList.remove(DRAGGING_CLASS);
});

afterEach(() => {
  if (root) unmount();
  document.body.classList.remove(DRAGGING_CLASS);
});

describe('usePointerDrag state machine', () => {
  it('does not arm a drag below the start threshold', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100), { id: 'a' });
    });
    fire(windowEvent('pointermove', 103, 103));
    expect(api!.handle).toBeNull();
    fire(windowEvent('pointerup', 103, 103));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('arms past the threshold and commits the planned drop on release', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100), { id: 'a' });
    });
    fire(windowEvent('pointermove', 110, 110));
    expect(api!.handle).toEqual({ id: 'a' });
    expect(api!.target).toBeNull();
    fire(windowEvent('pointermove', 140, 140));
    expect(api!.target).toEqual({ where: 'target' });
    fire(windowEvent('pointerup', 140, 140));
    expect(onDrop).toHaveBeenCalledExactlyOnceWith({ moved: 'plan' });
    expect(api!.handle).toBeNull();
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });

  it('does not commit when the plan is null', () => {
    const onDrop = vi.fn();
    render(baseOptions({ plan: () => null, onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100), { id: 'a' });
    });
    fire(windowEvent('pointermove', 140, 140));
    expect(api!.target).toBeNull();
    fire(windowEvent('pointerup', 140, 140));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('Escape cancels an armed drag without committing and clears the selection lock', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100), { id: 'a' });
    });
    fire(windowEvent('pointermove', 140, 140));
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(true);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onDrop).not.toHaveBeenCalled();
    expect(api!.handle).toBeNull();
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });

  it('lets a new press replace one whose release never arrived', () => {
    platform.android = true;
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => api!.press(pressEvent(0, 0), { id: 'a' }));
    act(() => api!.press(pressEvent(10, 10), { id: 'b' }));
    fire(windowEvent('pointermove', 60, 60));
    expect(api!.handle).toEqual({ id: 'b' });
  });

  it('pointercancel tears the drag down without committing', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100), { id: 'a' });
    });
    fire(windowEvent('pointermove', 140, 140));
    fire(windowEvent('pointercancel', 140, 140));
    expect(onDrop).not.toHaveBeenCalled();
    expect(api!.handle).toBeNull();
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });

  it('unmounting mid-drag clears the body selection lock', () => {
    render(baseOptions());
    act(() => {
      api!.press(pressEvent(100, 100), { id: 'a' });
    });
    fire(windowEvent('pointermove', 140, 140));
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(true);
    unmount();
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
  });

  it('suppresses exactly one trailing click on the dragged key', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100), { id: 'a' });
    });
    fire(windowEvent('pointermove', 140, 140));
    fire(windowEvent('pointerup', 140, 140));
    expect(api!.suppressClick('a')).toBe(true);
    expect(api!.suppressClick('a')).toBe(false);
  });

  describe('stale click suppression', () => {
    function dragOnA() {
      render(baseOptions());
      act(() => {
        api!.press(pressEvent(100, 100), { id: 'a' });
      });
      fire(windowEvent('pointermove', 140, 140));
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('expires on the next tick after the release when no click follows', () => {
      dragOnA();
      fire(windowEvent('pointerup', 140, 140));
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(api!.suppressClick('a')).toBe(false);
    });

    it('expires after an Escape cancel once the button is released', () => {
      dragOnA();
      fire(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      fire(windowEvent('pointerup', 140, 140));
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(api!.suppressClick('a')).toBe(false);
    });

    it('expires on the next key after an Escape cancel', () => {
      dragOnA();
      fire(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      fire(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
      expect(api!.suppressClick('a')).toBe(false);
    });
  });

  it('ignores anything but the left button, so a right-click menu never arms a drag', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100, 2), { id: 'a' });
    });
    fire(windowEvent('pointermove', 140, 140));
    expect(api!.handle).toBeNull();
    fire(windowEvent('pointerup', 140, 140));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('ignores a press that starts inside an ignored selector', () => {
    const onDrop = vi.fn();
    render(baseOptions({ ignorePressWithin: 'button', onDrop }));
    const event = pressEvent(100, 100);
    act(() => {
      api!.press(event, { id: 'a' });
    });
    fire(windowEvent('pointermove', 140, 140));
    expect(api!.handle).toBeNull();
  });
});

describe('usePointerDrag on a touch screen', () => {
  beforeEach(() => {
    platform.android = true;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drags after a long press and follows the finger', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100, 0, 'touch'), { id: 'a' });
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fire(windowEvent('pointermove', 140, 140));
    expect(api!.handle).toEqual({ id: 'a' });
    const move = new Event('touchmove', { cancelable: true });
    window.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true);
    fire(windowEvent('pointerup', 140, 140));
    expect(onDrop).toHaveBeenCalledExactlyOnceWith({ moved: 'plan' });
    const after = new Event('touchmove', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('leaves a swipe before the hold to the browser', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100, 0, 'touch'), { id: 'a' });
    });
    fire(windowEvent('pointermove', 100, 130));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fire(windowEvent('pointermove', 100, 200));
    expect(api!.handle).toBeNull();
    fire(windowEvent('pointerup', 100, 200));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('pointercancel ends a held drag without a drop', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100, 0, 'touch'), { id: 'a' });
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fire(windowEvent('pointermove', 140, 140));
    fire(windowEvent('pointercancel', 140, 140));
    expect(api!.handle).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('gives a held finger that asks for the menu back to the menu', () => {
    const onDrop = vi.fn();
    render(baseOptions({ onDrop }));
    act(() => {
      api!.press(pressEvent(100, 100, 0, 'touch'), { id: 'a' });
    });
    act(() => {
      vi.advanceTimersByTime(400);
      raiseTouchContextMenu(document.body, 100, 100);
    });
    fire(windowEvent('pointermove', 140, 140));
    fire(windowEvent('pointerup', 140, 140));

    expect(api!.handle).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('drags a pen at once and holds off scrolling', () => {
    render(baseOptions());
    act(() => {
      api!.press(pressEvent(100, 100, 0, 'pen'), { id: 'a' });
    });
    const move = new Event('touchmove', { cancelable: true });
    window.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true);
    fire(windowEvent('pointermove', 120, 120));
    expect(api!.handle).toEqual({ id: 'a' });
  });
});

describe('usePointerDrag on desktop', () => {
  it('leaves a finger to the browser, lets a pen scroll and keeps the first press', () => {
    render(baseOptions());
    act(() => api!.press(pressEvent(100, 100, 0, 'touch'), { id: 'a' }));
    fire(windowEvent('pointermove', 160, 160));
    expect(api!.handle).toBeNull();

    act(() => api!.press(pressEvent(100, 100, 0, 'pen'), { id: 'a' }));
    const move = new Event('touchmove', { cancelable: true });
    window.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    act(() => api!.press(pressEvent(10, 10), { id: 'b' }));
    fire(windowEvent('pointermove', 160, 160));
    expect(api!.handle).toEqual({ id: 'a' });
  });
});
