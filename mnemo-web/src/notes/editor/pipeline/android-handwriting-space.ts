// Android only. Samsung handwriting sends each word as its own composition with no space between,
// so a composition that follows another with no real key press in between gets a space first.

import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

const WINDOW_MS = 4000;

const WORD_BEFORE = /[\p{L}\p{N}.,;:!?)"'\]]/u;

const key = new PluginKey('mnemo-android-handwriting-space');

function shouldInsertSpace(view: EditorView): boolean {
  const sel = view.state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const $pos = sel.$from;
  if (!$pos.parent.isTextblock) return false;
  if ($pos.parent.type.spec.code || $pos.parent.type.name.startsWith('code')) return false;
  if ($pos.parentOffset === 0) return false;
  if ($pos.marks().some((m) => m.type.name === 'codeMark')) return false;
  const before = $pos.parent.textBetween($pos.parentOffset - 1, $pos.parentOffset, undefined, '\ufffc');
  return before.length > 0 && WORD_BEFORE.test(before);
}

export function androidHandwritingSpace(): Plugin {
  let lastCompositionEnd = -Infinity;
  let lastKeydown = -Infinity;
  return new Plugin({
    key,
    props: {
      handleDOMEvents: {
        keydown(_view, event) {
          // Android reports IME input as keyCode 229, which is not a key press.
          if (event.isComposing || event.keyCode === 229) return false;
          lastKeydown = Date.now();
          return false;
        },
        compositionend() {
          lastCompositionEnd = Date.now();
          return false;
        },
        // Runs before the view's own handler marks it composing, so this is still a plain edit.
        compositionstart(view) {
          if (view.composing) return false;
          const now = Date.now();
          if (now - lastCompositionEnd > WINDOW_MS) return false;
          if (now - lastKeydown <= WINDOW_MS) return false;
          if (!shouldInsertSpace(view)) return false;
          view.dispatch(view.state.tr.insertText(' '));
          return false;
        },
      },
    },
  });
}
