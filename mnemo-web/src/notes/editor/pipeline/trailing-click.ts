import { Plugin, TextSelection } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { lineOf } from '../blocks/shared';
import { isContentVisuallyEmpty } from '../commands/structure';
import { asOwnUndoStep } from '../history';
import { isAndroid } from '../../../lib/platform';

function isSpareTextBlock(node: PMNode): boolean {
  if (node.type.name !== 'paragraph') return false;
  const line = lineOf(node);
  return line !== null && node.childCount === 1 && isContentVisuallyEmpty(line.content);
}

function pressedBelowEverything(view: EditorView, event: MouseEvent, touch: boolean): boolean {
  // A finger is retargeted to the nearest editable element, so a tap under a block lands on it.
  const target = event.target as Node | null;
  if (target !== view.dom && !(touch && target && view.dom.contains(target))) return false;
  const last = view.dom.lastElementChild;
  if (!last) return false;
  return event.clientY > last.getBoundingClientRect().bottom;
}

function appendAndFocus(view: EditorView): void {
  const { state } = view;
  const last = state.doc.lastChild;

  if (last && isSpareTextBlock(last)) {
    const at = state.doc.content.size - last.nodeSize + 2;
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)).scrollIntoView());
    return;
  }

  const { paragraph, line } = state.schema.nodes;
  const at = state.doc.content.size;
  const tr = state.tr.insert(at, paragraph.create(null, line.create()));
  tr.setSelection(TextSelection.create(tr.doc, at + 2));
  view.dispatch(asOwnUndoStep(tr.scrollIntoView()));
}

export function trailingClickPlugin(): Plugin {
  let touch = false;
  return new Plugin({
    props: {
      handleDOMEvents: {
        pointerdown(_view, event) {
          touch = isAndroid && (event.pointerType === 'touch' || event.pointerType === 'pen');
          return false;
        },
        mousedown(view, event) {
          if (!view.editable || event.button !== 0) return false;
          if (!pressedBelowEverything(view, event, touch)) return false;
          // Prevents the browser from moving focus or setting a selection from the coordinates.
          event.preventDefault();
          appendAndFocus(view);
          view.focus();
          return true;
        },
      },
    },
  });
}
