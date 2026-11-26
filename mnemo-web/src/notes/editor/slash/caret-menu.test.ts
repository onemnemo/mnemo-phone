// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EditorState, PluginKey, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { createDocumentMapper } from '../mapper/document';
import { createEditorSchema } from '../schema';
import { block, span } from '../mapper/fixtures';
import { caretMenuPlugin, type CaretTrigger } from './caret-menu';
import type { MenuRow } from './menu-view';

vi.mock('../../../lib/platform', () => ({ isAndroid: true }));

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

beforeAll(() => {
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    // no layout to scroll
  };
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('a pick deferred while the Android keyboard composes', () => {
  it('finds its row again when the rows are rebuilt as new objects', () => {
    vi.useFakeTimers();
    const picked = vi.fn();
    const make = (key: string): MenuRow => ({
      key,
      group: 'g',
      tile: { glyph: key },
      label: key,
    });
    const key = new PluginKey<CaretTrigger | null>('caret-menu-test');
    const plugin = caretMenuPlugin<MenuRow>({
      key,
      reader: { trigger: '/', spaces: true },
      translate: (k) => k,
      listLabel: 'L',
      rows: () => [make('a'), make('b')],
      pick: (_view, row) => picked(row.key),
      dismissOnNoMatch: false,
      picksOnBareTrigger: true,
    });
    const result = mapper.toDoc([block('Text', [span('')])]);
    if (!result.ok) throw new Error('quarantined');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView(container, { state: EditorState.create({ doc: result.doc, schema, plugins: [plugin] }) });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    view.dispatch(view.state.tr.insertText('/', 2, 2));

    let composing = true;
    Object.defineProperty(view, 'composing', { get: () => composing, configurable: true });
    view.dom.addEventListener('blur', () => {
      composing = false;
      view.dispatch(view.state.tr);
    });
    view.dom.focus();

    const rows = document.querySelectorAll<HTMLElement>('[data-row]');
    rows[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    vi.runAllTimers();

    expect(picked).toHaveBeenCalledWith('b');
    vi.useRealTimers();
  });
});
