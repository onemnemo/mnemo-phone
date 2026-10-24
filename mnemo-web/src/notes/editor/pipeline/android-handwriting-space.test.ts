import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../schema';
import { androidHandwritingSpace } from './android-handwriting-space';

const { schema } = createEditorSchema();

function line(text: string): PMNode {
  return schema.nodes.line.create(null, text ? schema.text(text) : null);
}
function doc(block: PMNode): PMNode {
  return schema.nodes.doc.create(null, [block]);
}
function paraDoc(text: string): PMNode {
  return doc(schema.nodes.paragraph.create(null, line(text)));
}

type Handlers = Record<string, (view: EditorView, event: Event) => boolean>;

function setup(document: PMNode, caret: number) {
  const plugin = androidHandwritingSpace();
  let state = EditorState.create({ schema, doc: document, plugins: [plugin] });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, caret)));
  const view = {
    composing: false,
    get state() {
      return state;
    },
    dispatch(tr: Parameters<EditorState['apply']>[0]) {
      state = state.apply(tr);
    },
  } as unknown as EditorView & { composing: boolean };
  const h = plugin.props.handleDOMEvents as unknown as Handlers;
  const fire = (name: string, fields: Record<string, unknown> = {}) =>
    h[name](view, Object.assign(new Event(name), fields));
  return { view, fire, text: () => state.doc.textContent };
}

describe('androidHandwritingSpace', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
  });
  afterEach(() => vi.useRealTimers());

  it('inserts one space when a composition follows a finished word', () => {
    const t = setup(paraDoc('This'), 6);
    t.fire('compositionend');
    vi.advanceTimersByTime(800);
    expect(t.fire('compositionstart')).toBe(false);
    expect(t.text()).toBe('This ');
  });

  it('adds nothing when the character before the caret is a space', () => {
    const t = setup(paraDoc('This '), 7);
    t.fire('compositionend');
    vi.advanceTimersByTime(500);
    t.fire('compositionstart');
    expect(t.text()).toBe('This ');
  });

  it('adds nothing at the start of a block', () => {
    const t = setup(paraDoc(''), 2);
    t.fire('compositionend');
    t.fire('compositionstart');
    expect(t.text()).toBe('');
  });

  it('adds nothing after a key press', () => {
    const t = setup(paraDoc('This'), 6);
    t.fire('compositionend');
    vi.advanceTimersByTime(300);
    t.fire('keydown');
    vi.advanceTimersByTime(300);
    t.fire('compositionstart');
    expect(t.text()).toBe('This');
  });

  it.each([{ keyCode: 229 }, { isComposing: true }])('still adds the space after an IME keydown (%o)', (fields) => {
    const t = setup(paraDoc('This'), 6);
    t.fire('compositionend');
    vi.advanceTimersByTime(300);
    t.fire('keydown', fields);
    vi.advanceTimersByTime(300);
    t.fire('compositionstart');
    expect(t.text()).toBe('This ');
  });

  it('adds nothing when the view is already composing', () => {
    const t = setup(paraDoc('This'), 6);
    t.fire('compositionend');
    t.view.composing = true;
    t.fire('compositionstart');
    expect(t.text()).toBe('This');
  });

  it('adds nothing when the last composition ended over 4000 ms ago', () => {
    const t = setup(paraDoc('This'), 6);
    t.fire('compositionend');
    vi.advanceTimersByTime(4001);
    t.fire('compositionstart');
    expect(t.text()).toBe('This');
  });

  it('adds nothing when no composition has ended yet', () => {
    const t = setup(paraDoc('This'), 6);
    t.fire('compositionstart');
    expect(t.text()).toBe('This');
  });

  it('adds nothing in a code block', () => {
    const code = schema.nodes.codeBlock.createAndFill()!;
    const withText = code.copy(
      schema.nodes.codeLine ? code.content.replaceChild(0, schema.nodes.codeLine.create(null, schema.text('foo'))) : code.content,
    );
    const t = setup(doc(withText), 3);
    t.fire('compositionend');
    t.fire('compositionstart');
    expect(t.text()).toBe('foo');
  });
});
