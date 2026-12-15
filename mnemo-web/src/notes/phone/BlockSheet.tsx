import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { AppIcon } from '@/components/icon/AppIcon';
import { useT } from '@/i18n/useT';
import { Z_LAYERS } from '@/lib/z-layers';

import { insertBlockBelow, locateBlock } from '../editor/chrome/block-commands';
import { blockContext } from '../editor/commands/caret-block';
import type { BlockRegistry } from '../editor/registry/build';
import { insertHostFor } from '../editor/slash/insert-menu';
import type { SlashRow } from '../editor/slash/rows';
import { OPEN_SYMBOL_PICKER, runRow, type SymbolPickerRequest } from '../editor/slash/run-row';

/**
 * Stages the insert at the caret block. An empty line becomes the new block, as the slash menu
 * does. Any other line keeps its text and the new block goes below it.
 */
function stageAt(state: EditorState, registry: BlockRegistry, blockPos: number, sid: string): Transaction | null {
  const located = locateBlock(state, registry, blockPos, sid);
  if (!located) return null;
  const { node } = located;
  if (node.type.name === 'paragraph' && node.childCount === 1 && node.firstChild?.content.size === 0) return state.tr;
  return insertBlockBelow(state, located);
}

/** The phone's block picker: every block the slash menu offers, as a grid in a sheet from the bottom. */
export function BlockSheet({
  open,
  view,
  registry,
  onClose,
}: {
  open: boolean;
  view: EditorView;
  registry: BlockRegistry;
  onClose: () => void;
}) {
  const t = useT();
  const host = open ? insertHostFor(view) : undefined;

  const groups = useMemo(() => {
    const byGroup = new Map<string, SlashRow[]>();
    for (const row of host?.rows ?? []) {
      const list = byGroup.get(row.group) ?? [];
      list.push(row);
      byGroup.set(row.group, list);
    }
    return [...byGroup];
  }, [host]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !host) return null;

  const pick = (row: SlashRow) => {
    const context = blockContext(view.state);
    if (!context) return onClose();
    const sid = String(context.block.attrs.sid ?? '');
    const blockPos = context.blockPos;
    const stage = () => stageAt(view.state, registry, blockPos, sid);
    const initial = stage();
    onClose();
    if (!initial) return;
    const bottom = window.innerHeight;
    const request: SymbolPickerRequest = {
      anchor: { top: bottom - 60, bottom: bottom - 60, left: 16, right: window.innerWidth - 16 },
      prepare: (state) => stageAt(state, registry, blockPos, sid),
    };
    runRow(view, row.entry, host.services, initial, stage, () => {
      view.dispatch(view.state.tr.setMeta(OPEN_SYMBOL_PICKER, request));
    });
  };

  return createPortal(
    <div className="fixed inset-0" style={{ zIndex: Z_LAYERS.modal }}>
      <div aria-hidden className="animate-scrim-in absolute inset-0 bg-scrim" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={host.translate('InsertBlock')}
        className="phone-sheet absolute inset-x-0 bottom-0 flex max-h-[75vh] flex-col rounded-t-[14px] bg-surface-float pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex h-12 shrink-0 items-center px-4">
          <div className="flex-1 text-[17px] font-semibold text-ink">{host.translate('InsertBlock')}</div>
          <button type="button" onClick={onClose} className="h-10 px-1 text-[16px] font-medium text-accent">
            {t('Common', 'Done')}
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-3 pb-4">
          {groups.map(([group, rows]) => (
            <section key={group} className="pt-2">
              <h3 className="px-1 pb-2 text-[13px] font-medium text-ink-3">{host.translate(group)}</h3>
              <div className="grid grid-cols-4 gap-1.5">
                {rows.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => pick(row)}
                    className="flex h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl bg-frame px-1 text-ink-2 active:bg-frame-active"
                  >
                    {'icon' in row.tile ? (
                      <AppIcon name={row.tile.icon} size={22} />
                    ) : (
                      <span className="text-[18px] leading-[22px]">{row.tile.glyph}</span>
                    )}
                    <span className="line-clamp-2 text-center text-[12px] leading-[14px]">{row.label}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
