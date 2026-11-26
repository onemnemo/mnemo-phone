// @vitest-environment jsdom

import { EditorView } from 'prosemirror-view';
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isTouchContextMenu } from '@/lib/android-input';
import { buildNoteEditState } from '../edit/build-edit-state';
import { blockOf, liveSegmentIds, locatedIssueFor, text } from './fixtures';
import { proofingKey } from './proofing-plugin';
import { DOUBLE_TAP_MS, installTapTrigger } from './tap-trigger';

vi.mock('@/lib/platform', () => ({ isAndroid: true }));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function harness() {
  const built = buildNoteEditState([blockOf({ sid: 'a', spans: [text('a wrongg word')] })]);
  if (!built.ok) throw new Error('quarantined');
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const view = new EditorView(mount, { state: built.state });
  const located = locatedIssueFor(view.state.doc, 'a', 'wrongg');
  view.dispatch(
    view.state.tr.setMeta(proofingKey, {
      type: 'answers',
      liveSegmentIds: liveSegmentIds(view.state.doc),
      segmentIds: [located.issue.segmentId],
      issues: [located],
    }),
  );
  const menus: Event[] = [];
  document.body.addEventListener('contextmenu', (event) => {
    if (isTouchContextMenu(event)) menus.push(event);
  });
  const uninstall = installTapTrigger(view);
  const mark = view.dom.querySelector('.proof-mark') as HTMLElement;
  const plain = view.dom.querySelector('p, [data-block]') as HTMLElement;
  const caret = () => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, located.from + 2)));
  const tap = (target: Element, pointerType = 'touch') => {
    const init = { bubbles: true, pointerType, isPrimary: true, pointerId: 1, clientX: 5, clientY: 5 };
    target.dispatchEvent(new PointerEvent('pointerdown', init));
    target.dispatchEvent(new PointerEvent('pointerup', init));
  };
  return { view, mark, plain, menus, caret, tap, uninstall };
}

describe('installTapTrigger', () => {
  it('opens the menu on a marked word once no second tap follows', () => {
    const h = harness();
    expect(h.mark).not.toBeNull();
    h.tap(h.mark);
    h.caret();
    vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
    expect(h.menus).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(h.menus).toHaveLength(1);
    h.uninstall();
  });

  it('leaves a double tap to select the word', () => {
    const h = harness();
    h.tap(h.mark);
    h.tap(h.mark);
    h.view.dispatch(h.view.state.tr.setSelection(TextSelection.create(h.view.state.doc, 3, 9)));
    vi.advanceTimersByTime(DOUBLE_TAP_MS * 2);
    expect(h.menus).toHaveLength(0);
    h.uninstall();
  });

  it('opens nothing for a pen, or for a tap away from a mark', () => {
    const h = harness();
    h.tap(h.mark, 'pen');
    h.caret();
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    h.tap(h.plain);
    vi.advanceTimersByTime(DOUBLE_TAP_MS);
    expect(h.menus).toHaveLength(0);
    h.uninstall();
  });
});
