import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { TextSelection, type Command, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { AppIcon } from '@/components/icon/AppIcon';
import { useT } from '@/i18n/useT';
import { useKeyboardInset } from '@/lib/keyboard-inset';
import { cn } from '@/lib/utils';

import { TURN_INTO_OPTIONS, canTurnInto, isCurrentType, type TurnIntoOption } from '../editor/chrome/block-commands';
import { COMMANDS_BY_ID, type DirectCommand, type SwatchCommand } from '../editor/commands/catalog';
import { blockContext } from '../editor/commands/caret-block';
import { indentListItem, outdentListItem } from '../editor/commands/list-nesting';
import { convertBlockType } from '../editor/commands/structure';
import { asOwnUndoStep, redo, undo } from '../editor/history';
import type { BlockRegistry } from '../editor/registry/build';
import { linkPopoverFor } from '../editor/toolbar/link-popover-registry';
import { BACKGROUND_SWATCHES, TEXT_SWATCHES, type SwatchCell } from '../editor/toolbar/palette';
import { BLOCK_ICONS } from '../editor/toolbar/toolbar-dom';
import { subscribeViewUpdates } from '../editor/view/view-updates';
import { BlockSheet } from './BlockSheet';

type Panel = 'main' | 'style' | 'color';

const STRIP_HEIGHT = 44;

const direct = (id: string) => COMMANDS_BY_ID.get(id) as DirectCommand;
const swatch = (id: string) => COMMANDS_BY_ID.get(id) as SwatchCommand;

const FORMATS = [
  { id: 'editor.bold', key: 'FormatBold', icon: 'formatting-toolbar/bold' },
  { id: 'editor.italic', key: 'FormatItalic', icon: 'formatting-toolbar/italic' },
  { id: 'editor.underline', key: 'FormatUnderline', icon: 'formatting-toolbar/underline' },
  { id: 'editor.strikethrough', key: 'StrikethroughTooltip', icon: 'formatting-toolbar/strikethrough' },
  { id: 'editor.highlight', key: 'HighlightTooltip', icon: 'formatting-toolbar/highlighter' },
  { id: 'editor.code', key: 'InlineCodeTooltip', icon: 'notes/code' },
] as const;

const optionById = (id: string) => TURN_INTO_OPTIONS.find((option) => option.id === id) as TurnIntoOption;

function currentOption(state: EditorState): TurnIntoOption | null {
  const context = blockContext(state);
  return context ? (TURN_INTO_OPTIONS.find((option) => isCurrentType(context.block, option)) ?? null) : null;
}

/** Runs a command against the view's current state, as one undo step when it builds a transaction. */
function runOn(view: EditorView, command: Command): boolean {
  return command(view.state, (tr) => view.dispatch(asOwnUndoStep(tr)), view);
}

/**
 * The editing strip that sits on top of the on-screen keyboard while a note has the caret.
 * With a caret it offers blocks and lists. With a text selection it offers formatting.
 */
export function KeyboardBar({ view, registry }: { view: EditorView; registry: BlockRegistry }) {
  const t = useT();
  const et = (key: string) => t('NotesEditor', key);
  const inset = useKeyboardInset();
  const barRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(() => view.hasFocus());
  const [panel, setPanel] = useState<Panel>('main');
  const [sheet, setSheet] = useState(false);
  const [, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const onFocusIn = () => setFocused(true);
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && barRef.current?.contains(next)) return;
      setFocused(false);
      setPanel('main');
    };
    const unsubscribe = subscribeViewUpdates(view, refresh);
    view.dom.addEventListener('focusin', onFocusIn);
    view.dom.addEventListener('focusout', onFocusOut);
    return () => {
      unsubscribe();
      view.dom.removeEventListener('focusin', onFocusIn);
      view.dom.removeEventListener('focusout', onFocusOut);
    };
  }, [view]);

  const { selection } = view.state;
  const selected = selection instanceof TextSelection && !selection.empty;
  const [panelFor, setPanelFor] = useState(selected);
  // Starting or ending a selection goes back to the first set of tools.
  if (panelFor !== selected) {
    setPanelFor(selected);
    setPanel('main');
  }
  const shown = panelFor === selected ? panel : 'main';

  // The caret keeps clear of the strip and, on iOS, of the keyboard under the page.
  useEffect(() => {
    const bottom = focused ? STRIP_HEIGHT + inset + 8 : 5;
    view.setProps({ scrollMargin: { top: 5, left: 5, right: 5, bottom } });
  }, [view, focused, inset]);

  if (!focused && !sheet) return null;

  const run = (command: Command) => {
    runOn(view, command);
  };
  // History commands carry their own undo meta.
  const runHistory = (command: Command) => {
    command(view.state, view.dispatch, view);
  };
  const canRun = (command: Command) => command(view.state, undefined, view);

  const context = blockContext(view.state);
  const turnable = context !== null && canTurnInto(context.block);

  const turnInto = (option: TurnIntoOption) => {
    const context = blockContext(view.state);
    if (!context || !canTurnInto(context.block)) return;
    // Tapping the current type again turns the line back into text.
    const target = isCurrentType(context.block, option) && option.id !== 'text' ? optionById('text') : option;
    const type = view.state.schema.nodes[target.nodeName];
    if (!type) return;
    view.dispatch(asOwnUndoStep(convertBlockType(view.state.tr, context.blockPos, context.block, type, { attrs: target.attrs })));
  };

  const openLink = () => {
    const box = barRef.current?.getBoundingClientRect();
    if (!box) return;
    linkPopoverFor(view)?.toggle({ top: box.top, bottom: box.top, left: box.left + 16, right: box.right - 16 }, { inPlace: true });
  };

  // The keyboard goes down so the sheet has the screen, and comes back when it closes.
  const openSheet = () => {
    setSheet(true);
    (view.dom as HTMLElement).blur();
  };

  const hideKeyboard = () => {
    setPanel('main');
    (view.dom as HTMLElement).blur();
  };

  const style = currentOption(view.state);
  const canIndent = canRun(indentListItem);
  const canOutdent = canRun(outdentListItem);

  let tools: ReactNode;
  if (shown === 'style') {
    tools = (
      <>
        {TURN_INTO_OPTIONS.map((option) => (
          <BarChip key={option.id} active={style?.id === option.id} icon={BLOCK_ICONS[option.id] ?? 'notes/text'} onPress={() => turnInto(option)}>
            {et(option.labelKey)}
          </BarChip>
        ))}
      </>
    );
  } else if (shown === 'color') {
    const foreground = swatch('editor.color.foreground');
    const background = swatch('editor.color.background');
    const pick = (command: SwatchCommand, cell: SwatchCell) => run(cell.token ? command.runWith(cell.token) : command.clear);
    tools = (
      <>
        {TEXT_SWATCHES.map((cell) => (
          <SwatchButton key={`text-${cell.token}`} cell={cell} kind="text" label={cell.labelKey ? et(cell.labelKey) : et('TextColor')} active={foreground.activeToken(view.state) === cell.token} onPress={() => pick(foreground, cell)} />
        ))}
        <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-line-soft" />
        {BACKGROUND_SWATCHES.map((cell) => (
          <SwatchButton key={`fill-${cell.token}`} cell={cell} kind="fill" label={cell.labelKey ? et(cell.labelKey) : et('BackgroundColor')} active={background.activeToken(view.state) === cell.token} onPress={() => pick(background, cell)} />
        ))}
      </>
    );
  } else if (selected) {
    tools = (
      <>
        {FORMATS.map((format) => {
          const command = direct(format.id);
          return (
            <BarButton
              key={format.id}
              label={et(format.key)}
              icon={format.icon}
              active={command.isActive?.(view.state) ?? false}
              onPress={() => run(command.run)}
            />
          );
        })}
        <BarButton label={et('FormatLink')} icon="formatting-toolbar/link" onPress={openLink} />
        <BarButton label={et('Color')} icon="formatting-toolbar/color" onPress={() => setPanel('color')} />
      </>
    );
  } else {
    tools = (
      <>
        <BarButton label={et('InsertBlock')} icon="common/plus" onPress={openSheet} />
        {/* Tools that cannot act here are left out, so the strip never reads as frozen. */}
        {turnable ? (
          <>
            <BarButton label={et('TextStyle')} icon="type" onPress={() => setPanel('style')} />
            <BarButton label={et('BulletList')} icon="notes/bullet-list" active={style?.id === 'bullet'} onPress={() => turnInto(optionById('bullet'))} />
            <BarButton label={et('Checklist')} icon="notes/todo" active={style?.id === 'checklist'} onPress={() => turnInto(optionById('checklist'))} />
          </>
        ) : null}
        {canOutdent || canIndent ? (
          <>
            <BarButton label={t('Notes', 'Outdent')} icon="indent-decrease" disabled={!canOutdent} onPress={() => run(outdentListItem)} />
            <BarButton label={t('Notes', 'Indent')} icon="indent-increase" disabled={!canIndent} onPress={() => run(indentListItem)} />
          </>
        ) : null}
        <BarButton label={t('Common', 'Undo')} icon="common/undo" disabled={!canRun(undo)} onPress={() => runHistory(undo)} />
        <BarButton label={et('Redo')} icon="redo-2" disabled={!canRun(redo)} onPress={() => runHistory(redo)} />
      </>
    );
  }

  return (
    <>
      {focused ? (
        <div
          ref={barRef}
          role="toolbar"
          aria-label={et('EditingTools')}
          className={cn(
            'fixed inset-x-0 z-40 box-content flex h-11 items-center border-t border-line-soft bg-surface-float',
            // With no keyboard up, the strip sits above the home indicator.
            inset === 0 && 'pb-[env(safe-area-inset-bottom)]',
          )}
          style={{ bottom: inset }}
          // Every press keeps the caret in the note, so the keyboard stays up.
          onPointerDown={(event) => event.preventDefault()}
          onMouseDown={(event) => event.preventDefault()}
        >
          {shown === 'main' ? null : (
            <div className="flex h-full shrink-0 items-center border-r border-line-soft px-1.5">
              <BarButton label={t('Common', 'Back')} icon="common/chevron-left" onPress={() => setPanel('main')} />
            </div>
          )}
          {/* Keyed so each set of tools starts scrolled to its first one. */}
          <div key={`${shown}-${String(selected)}`} className="phone-hscroll flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1.5">
            {tools}
          </div>
          <div className="flex h-full shrink-0 items-center border-l border-line-soft px-1.5">
            <BarButton label={et('HideKeyboard')} icon="keyboard-off" onPress={hideKeyboard} />
          </div>
        </div>
      ) : null}
      <BlockSheet
        open={sheet}
        view={view}
        registry={registry}
        onClose={() => {
          setSheet(false);
          view.focus();
        }}
      />
    </>
  );
}

function BarButton({
  label,
  icon,
  active = false,
  disabled = false,
  onPress,
}: {
  label: string;
  icon: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onClick={onPress}
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-lg text-ink-2 active:bg-frame-active disabled:text-ink-4',
        active && 'bg-frame-active text-ink',
      )}
    >
      <AppIcon name={icon} size={20} />
    </button>
  );
}

function BarChip({ active, icon, onPress, children }: { active: boolean; icon: string; onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onPress}
      className={cn(
        'flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[15px] text-ink-2 active:bg-frame-active',
        active && 'bg-frame-active text-ink',
      )}
    >
      <AppIcon name={icon} size={18} />
      {children}
    </button>
  );
}

function SwatchButton({ cell, kind, label, active, onPress }: { cell: SwatchCell; kind: 'text' | 'fill'; label: string; active: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onPress}
      className={cn('grid size-10 shrink-0 place-items-center rounded-lg', active && 'bg-frame-active')}
    >
      {cell.cssVar === null ? (
        <AppIcon name="formatting-toolbar/ban" size={18} className="text-ink-3" />
      ) : kind === 'text' ? (
        <span className="inline-flex" style={{ color: `var(${cell.cssVar})` }}>
          <AppIcon name="baseline" size={20} />
        </span>
      ) : (
        <span className="size-6 rounded-full" style={{ background: `var(${cell.cssVar})` }} />
      )}
    </button>
  );
}
