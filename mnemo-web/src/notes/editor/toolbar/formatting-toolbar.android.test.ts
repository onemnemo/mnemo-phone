// @vitest-environment jsdom

/**
 * The formatting toolbar under the Android app, where a finger or pen tap sends pointer events
 * and then compatibility mouse events, and a double tap selects the word around the second tap.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { createDocumentMapper } from '../mapper/document';
import { createEditorSchema } from '../schema';
import { block, span } from '../mapper/fixtures';
import { formattingToolbarPlugin } from './formatting-toolbar';
import { raiseTouchContextMenu } from '../../../lib/android-input';

vi.mock('../../../lib/platform', () => ({ isAndroid: true }));

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

beforeAll(() => {
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

function mount(text: string): EditorView {
  const result = mapper.toDoc([block('Text', [span(text)])]);
  if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
  const state = EditorState.create({
    doc: result.doc,
    schema,
    plugins: [formattingToolbarPlugin({ translate: (key) => `t:${key}` })],
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  return new EditorView(host, { state });
}

function isShown(): boolean {
  const el = document.querySelector('.notes-formatting-toolbar');
  if (!el) throw new Error('toolbar not in the document');
  return !el.hasAttribute('data-hidden');
}

function textNode(view: EditorView): Text {
  const walker = document.createTreeWalker(view.dom, NodeFilter.SHOW_TEXT);
  const node = walker.nextNode();
  if (!node) throw new Error('no text in the editor');
  return node as Text;
}

/** One finger tap as Chrome on Android reports it. */
function tap(view: EditorView, pointerType: 'touch' | 'pen', afterMouseDown?: () => void): void {
  const target = textNode(view).parentElement ?? view.dom;
  const init = { bubbles: true, cancelable: true, pointerType, isPrimary: true };
  target.dispatchEvent(new PointerEvent('pointerdown', init));
  target.dispatchEvent(new PointerEvent('pointerup', init));
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  afterMouseDown?.();
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

/** What the engine does around the second tap: selects the word in the DOM only. */
function selectWordInDom(view: EditorView, from: number, to: number): void {
  const node = textNode(view);
  document.getSelection()?.setBaseAndExtent(node, from, node, to);
  document.dispatchEvent(new Event('selectionchange'));
}

describe('a double tap on Android', () => {
  it.each(['touch', 'pen'] as const)('shows the toolbar once the word selection settles (%s)', (pointerType) => {
    const view = mount('hello world');
    expect(isShown()).toBe(false);

    tap(view, pointerType);
    tap(view, pointerType, () => selectWordInDom(view, 0, 5));
    vi.advanceTimersByTime(200);

    expect(view.state.selection.empty).toBe(false);
    expect(isShown()).toBe(true);
    view.destroy();
  });

  it('is not hidden by compatibility mouse events that arrive after it showed', () => {
    const view = mount('hello world');
    tap(view, 'touch');
    tap(view, 'touch');
    selectWordInDom(view, 0, 5);
    vi.advanceTimersByTime(200);
    expect(isShown()).toBe(true);

    const target = textNode(view).parentElement ?? view.dom;
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(200);

    expect(isShown()).toBe(true);
    view.destroy();
  });

  it('shows when the editor itself picked up the word selection', () => {
    const view = mount('hello world');
    tap(view, 'touch');
    tap(view, 'touch', () => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 7)));
    });
    vi.advanceTimersByTime(200);

    expect(isShown()).toBe(true);
    view.destroy();
  });

  it('stays dismissed through a selectionchange that leaves the selection where it was', () => {
    const view = mount('hello world');
    tap(view, 'touch');
    tap(view, 'touch', () => selectWordInDom(view, 0, 5));
    vi.advanceTimersByTime(200);
    expect(isShown()).toBe(true);

    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(isShown()).toBe(false);

    document.dispatchEvent(new Event('selectionchange'));
    vi.advanceTimersByTime(200);
    expect(isShown()).toBe(false);

    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 7, 12)));
    document.dispatchEvent(new Event('selectionchange'));
    vi.advanceTimersByTime(200);
    expect(isShown()).toBe(true);
    view.destroy();
  });

  it('hides once a later tap collapses the selection', () => {
    const view = mount('hello world');
    tap(view, 'touch');
    tap(view, 'touch', () => selectWordInDom(view, 0, 5));
    vi.advanceTimersByTime(200);
    expect(isShown()).toBe(true);

    const node = textNode(view);
    tap(view, 'touch', () => {
      document.getSelection()?.setBaseAndExtent(node, 8, node, 8);
      document.dispatchEvent(new Event('selectionchange'));
    });
    // The settle, then the close debounce.
    vi.advanceTimersByTime(400);

    expect(isShown()).toBe(false);
    view.destroy();
  });
});

describe('a long press on Android', () => {
  it('leaves the screen to the menu it opened while the word it selected settles', () => {
    const view = mount('hello world');
    const target = textNode(view).parentElement ?? view.dom;
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
    raiseTouchContextMenu(target, 10, 10);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.appendChild(menu);
    selectWordInDom(view, 0, 5);
    target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', isPrimary: true }));
    vi.advanceTimersByTime(200);

    expect(view.state.selection.empty).toBe(false);
    expect(isShown()).toBe(false);

    menu.remove();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 7, 12)));
    document.dispatchEvent(new Event('selectionchange'));
    vi.advanceTimersByTime(200);
    expect(isShown()).toBe(true);
    view.destroy();
  });

  it('hides a toolbar that was already up when the menu opens', () => {
    const view = mount('hello world');
    tap(view, 'touch');
    tap(view, 'touch', () => selectWordInDom(view, 0, 5));
    vi.advanceTimersByTime(200);
    expect(isShown()).toBe(true);

    raiseTouchContextMenu(textNode(view).parentElement ?? view.dom, 10, 10);
    vi.advanceTimersByTime(200);

    expect(isShown()).toBe(false);
    view.destroy();
  });
});
