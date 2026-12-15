// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildNoteEditState } from '../edit/build-edit-state';
import { block, span } from '../editor/mapper/fixtures';
import { resolveServices, toNodeViews } from '../editor/view/nodeviews';
import { KeyboardBar } from './KeyboardBar';

vi.mock('@/lib/form-factor', () => ({ formFactor: () => 'phone' }));
vi.mock('@/i18n/useT', () => ({ useT: () => (_ns: string, key: string) => key }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Blocks = Parameters<typeof buildNoteEditState>[0];

// The editor's own floating toolbar is a toolbar too, so the strip is found by its name.
const BAR = '[aria-label="EditingTools"]';

let root: Root | null = null;
let view: EditorView | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

function mount(blocks: Blocks): EditorView {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error('fixture did not build');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const mounted = new EditorView(host, { state: built.state, nodeViews: toNodeViews(built.registry, resolveServices()) });
  view = mounted;
  const chrome = document.createElement('div');
  document.body.appendChild(chrome);
  root = createRoot(chrome);
  act(() => root?.render(<KeyboardBar view={mounted} registry={built.registry} />));
  return mounted;
}

/** Puts the caret, or a selection when `to` is given, inside the text of the nth textblock. */
function select(target: EditorView, nth: number, from: number, to = from): void {
  let start = -1;
  let seen = 0;
  target.state.doc.descendants((node, pos) => {
    if (start >= 0) return false;
    if (node.isTextblock) {
      if (seen === nth) start = pos + 1;
      seen++;
      return false;
    }
    return true;
  });
  act(() => {
    target.dispatch(target.state.tr.setSelection(TextSelection.create(target.state.doc, start + from, start + to)));
    target.dom.focus();
    target.dom.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  });
}

const button = (label: string) => document.querySelector<HTMLButtonElement>(`${BAR} button[aria-label="${label}"]`);
const press = (element: HTMLElement | null) => {
  if (!element) throw new Error('missing button');
  act(() => element.click());
};
const types = (target: EditorView) => {
  const names: string[] = [];
  target.state.doc.forEach((node) => names.push(node.type.name));
  return names;
};

describe('KeyboardBar', () => {
  it('shows only while the note has the caret', () => {
    const mounted = mount([block('Text', [span('One')])]);
    expect(document.querySelector(BAR)).toBeNull();
    select(mounted, 0, 1);
    expect(button('InsertBlock')).not.toBeNull();
  });

  it('turns the caret line into a bullet, and back into text on a second press', () => {
    const mounted = mount([block('Text', [span('One')])]);
    select(mounted, 0, 1);
    press(button('BulletList'));
    expect(types(mounted)).toEqual(['bulletItem']);
    expect(button('BulletList')?.getAttribute('aria-pressed')).toBe('true');
    press(button('BulletList'));
    expect(types(mounted)).toEqual(['paragraph']);
  });

  it('turns the line into a heading from the text style row', () => {
    const mounted = mount([block('Text', [span('One')])]);
    select(mounted, 0, 1);
    press(button('TextStyle'));
    press([...document.querySelectorAll<HTMLButtonElement>(`${BAR} button`)].find((b) => b.textContent === 'Heading2') ?? null);
    const first = mounted.state.doc.firstChild;
    expect([first?.type.name, first?.attrs.level]).toEqual(['heading', 2]);
  });

  it('swaps to the formatting tools for a selection and makes it bold', () => {
    const mounted = mount([block('Text', [span('One two')])]);
    select(mounted, 0, 0, 3);
    expect(button('InsertBlock')).toBeNull();
    press(button('FormatBold'));
    const marks = mounted.state.doc.firstChild?.firstChild?.firstChild?.marks.map((mark) => mark.type.name);
    expect(marks).toContain('strong');
    expect(button('FormatBold')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('leaves a block that cannot change type alone', () => {
    const mounted = mount([block('Callout', [span('Careful')], { kind: 'callout', emoji: 'x', tone: 'warn' })]);
    select(mounted, 0, 1);
    expect(button('BulletList')?.disabled).toBe(true);
    expect(button('TextStyle')?.disabled).toBe(true);
    expect(types(mounted)).toEqual(['callout']);
  });

  it('undoes and redoes a change made from the strip', () => {
    const mounted = mount([block('Text', [span('One')])]);
    select(mounted, 0, 1);
    expect(button('Redo')?.disabled).toBe(true);
    press(button('BulletList'));
    press(button('Undo'));
    expect(types(mounted)).toEqual(['paragraph']);
    press(button('Redo'));
    expect(types(mounted)).toEqual(['bulletItem']);
  });

  it('goes back to the first tools when the selection ends', () => {
    const mounted = mount([block('Text', [span('One two')])]);
    select(mounted, 0, 0, 3);
    press(button('Color'));
    expect(button('Back')).not.toBeNull();
    select(mounted, 0, 1);
    expect(button('Back')).toBeNull();
    expect(button('InsertBlock')).not.toBeNull();
  });

  it('hides the keyboard by taking focus from the note', () => {
    const mounted = mount([block('Text', [span('One')])]);
    select(mounted, 0, 1);
    press(button('HideKeyboard'));
    expect(mounted.hasFocus()).toBe(false);
  });
});

describe('BlockSheet', () => {
  const tile = (label: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === label) ?? null;

  it('lists the slash menu blocks and turns an empty line into the picked block', () => {
    const mounted = mount([block('Text', [span('One')]), block('Text', [])]);
    select(mounted, 1, 0);
    press(button('InsertBlock'));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    press(tile('Divider'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // As with the slash menu, a new line follows the divider for the caret.
    expect(types(mounted)).toEqual(['paragraph', 'divider', 'paragraph']);
  });

  it('puts the picked block below a line that has text', () => {
    const mounted = mount([block('Text', [span('One')])]);
    select(mounted, 0, 1);
    press(button('InsertBlock'));
    press(tile('Divider'));
    expect(types(mounted).slice(0, 2)).toEqual(['paragraph', 'divider']);
    expect(mounted.state.doc.firstChild?.textContent).toBe('One');
  });
});
