// A tap on a marked word opens the editor's menu on the Android app, where there is no right click.

import type { EditorView } from 'prosemirror-view';
import { raiseTouchContextMenu, TOUCH_MENU_MS } from '@/lib/android-input';
import { markUnder } from './proofing-actions';

/** How long a tap waits for a second one, which would make it the double tap that selects the word. */
export const DOUBLE_TAP_MS = 300;

const TAP_SLOP = 8;

/** Wires the tap to a view and hands back the way to unwire it. */
export function installTapTrigger(view: EditorView): () => void {
  let down: { pointerId: number; x: number; y: number; at: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onDown = (event: PointerEvent) => {
    clearTimeout(timer);
    down =
      event.pointerType === 'touch' && event.isPrimary
        ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp }
        : null;
  };

  const onUp = (event: PointerEvent) => {
    const start = down;
    down = null;
    if (!start || event.pointerId !== start.pointerId || event.timeStamp - start.at >= TOUCH_MENU_MS) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_SLOP) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !view.dom.contains(target) || !markUnder(view, target)) return;
    timer = setTimeout(() => {
      // A caret, not a selection: the tap only placed it, and the word is still marked.
      const mark = view.isDestroyed || !view.state.selection.empty ? null : markUnder(view, target);
      if (mark && target.isConnected) raiseTouchContextMenu(target, mark.rect.left, mark.rect.bottom);
    }, DOUBLE_TAP_MS);
  };

  document.addEventListener('pointerdown', onDown, true);
  view.dom.addEventListener('pointerup', onUp);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('pointerdown', onDown, true);
    view.dom.removeEventListener('pointerup', onUp);
  };
}
