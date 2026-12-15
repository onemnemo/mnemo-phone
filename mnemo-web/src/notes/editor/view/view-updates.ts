import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

const listeners = new WeakMap<EditorView, Set<() => void>>();

/** Calls the listener after every state the view takes on, selection changes included. */
export function subscribeViewUpdates(view: EditorView, listener: () => void): () => void {
  const set = listeners.get(view) ?? new Set();
  set.add(listener);
  listeners.set(view, set);
  return () => {
    set.delete(listener);
  };
}

/** Lets UI outside the editor, such as the phone keyboard strip, follow the view's state. */
export function viewUpdatesPlugin(): Plugin {
  return new Plugin({
    view: () => ({
      update(view) {
        const set = listeners.get(view);
        if (!set) return;
        for (const listener of set) listener();
      },
    }),
  });
}
