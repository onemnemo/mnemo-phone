import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react"
import { DropdownMenu } from "radix-ui"

import { Menu, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { CONTENT_CLASS } from "@/components/ui/menu-styles"
import { useT } from "@/i18n/useT"
import { isTouchContextMenu } from "@/lib/android-input"
import { isAndroid } from "@/lib/platform"

import { cameraSignal } from "../canvas/camera-signal"
import type { MindmapEditor } from "../edit/useMindmapEditor"
import { selectOnly, type Selection } from "../interaction/selection"
import type { Scene } from "../model/scene"
import { runImageAction, type ImageAction } from "./image-actions"
import { isImageSlot } from "./image-fill"
import { focusCanvas, isChromeControl, isTyping } from "./route-guards"

export type ImageMenuRow =
  | { readonly id: ImageAction | "choose" | "addChild" | "addSibling"; readonly label: string; readonly icon: string; readonly danger?: boolean }
  | "separator"

const DELETE_ROW: ImageMenuRow = { id: "delete", label: "Delete", icon: "common/trash", danger: true }

export function imageMenuRows(filled: boolean): readonly ImageMenuRow[] {
  if (!filled) {
    return [{ id: "choose", label: "ImageChoose", icon: "image-plus" }, "separator", DELETE_ROW]
  }
  return [
    { id: "replace", label: "ImageReplace", icon: "image-plus" },
    { id: "crop", label: "ImageCrop", icon: "crop" },
    "separator",
    { id: "copy", label: "ImageCopy", icon: "copy" },
    { id: "download", label: "ImageDownload", icon: "download" },
    "separator",
    { id: "remove", label: "ImageRemove", icon: "eraser" },
    DELETE_ROW,
  ]
}

/**
 * What the menu offers on anything but a picture: a way to take it off the map by touch, and on a
 * single node the two adds that Tab and Enter do from a keyboard.
 */
export function elementMenuRows(canAdd = false): readonly ImageMenuRow[] {
  if (!canAdd) {
    return [DELETE_ROW]
  }
  return [
    { id: "addChild", label: "AddChild", icon: "arrow-right" },
    { id: "addSibling", label: "AddSibling", icon: "arrow-down" },
    "separator",
    DELETE_ROW,
  ]
}

/** How long a press that opened the menu stays unable to choose from it. */
const SETTLE_MS = 350

interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

function nodeOf(pane: HTMLElement | null, id: string): HTMLElement | undefined {
  return [...(pane?.querySelectorAll<HTMLElement>(".mm-node") ?? [])].find((node) => node.dataset.mmId === id)
}

interface ImageMenuHost {
  readonly stage: RefObject<HTMLDivElement | null>
  readonly scene: Scene | null
  readonly selection: Selection
  readonly setSelection: (next: Selection) => void
  readonly editor: MindmapEditor
  readonly pick: (id: string) => void
  /** Takes these elements off the map as one edit. */
  readonly remove: (ids: readonly string[]) => void
  /** Adds a child or a sibling beside a node and starts editing it. */
  readonly add?: (id: string, where: "child" | "sibling") => void
}

export function useImageMenu({ stage, scene, selection, setSelection, editor, pick, remove, add }: ImageMenuHost) {
  const t = useT()
  const [open, setOpen] = useState<{ id: string; box: Box; fromPill: boolean; ids?: readonly string[] } | null>(null)
  const openedAt = useRef(0)
  // A row that opens a new node's field leaves the focus there when the menu goes.
  const keepFocus = useRef(false)
  const lastOpen = useRef<{ id: string; box: Box; fromPill: boolean; ids?: readonly string[] } | null>(null)
  // What kind of pointer pressed last, since a long press's context menu does not always say.
  const lastPointer = useRef("mouse")
  const latest = useRef(scene)
  useEffect(() => {
    latest.current = scene
  }, [scene])

  const onPointerDownCapture = useCallback((event: ReactPointerEvent) => {
    lastPointer.current = event.pointerType
  }, [])

  const openFor = useCallback(
    (id: string, fromPill = false, ids?: readonly string[]): boolean => {
      const pane = stage.current
      const node = nodeOf(pane, id)
      const host = fromPill ? node?.querySelector<HTMLElement>('[data-mm-chrome="imageMenu"]') : node
      if (!pane || !host) {
        return false
      }
      // Clamped to the pane so a large picture still gets a menu on screen.
      const bounds = pane.getBoundingClientRect()
      const rect = host.getBoundingClientRect()
      const left = Math.max(rect.left, bounds.left)
      const top = Math.max(rect.top, bounds.top)
      const right = Math.min(rect.right, bounds.right)
      const bottom = Math.min(rect.bottom, bounds.bottom)
      openedAt.current = !isAndroid || lastPointer.current === "mouse" ? 0 : performance.now()
      setOpen({
        id,
        fromPill,
        ids,
        box: {
          left: left - bounds.left,
          top: top - bounds.top,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        },
      })
      return true
    },
    [stage],
  )

  const openOnSelection = useCallback((): boolean => {
    const only = selection.elements.size === 1 ? [...selection.elements][0] : null
    const element = only ? scene?.elements.find((candidate) => candidate.id === only) : null
    return element?.kind === "image" ? openFor(element.id) : false
  }, [openFor, scene, selection])

  const onContextMenu = useCallback(
    (event: MouseEvent) => {
      const target = event.target as Element | null
      if (target?.closest?.('[role="menu"]')) {
        event.preventDefault()
        return
      }
      if (isTyping(target) || isChromeControl(target)) {
        return
      }
      const reported = (event.nativeEvent as Partial<PointerEvent>).pointerType
      // Android's own menu after a touch is dropped page-wide, and a held finger raises this one.
      if (isAndroid && isTouchContextMenu(event.nativeEvent)) {
        lastPointer.current = "touch"
      } else if (reported) {
        lastPointer.current = reported
      }
      const pointerType = lastPointer.current
      const id = target?.closest?.<HTMLElement>(".mm-node")?.dataset.mmId
      const element = id ? scene?.elements.find((candidate) => candidate.id === id) : null
      if (element?.kind === "image") {
        event.preventDefault()
        setSelection(selectOnly("element", element.id))
        openFor(element.id)
        return
      }
      // A long press with a finger or pen is the only way to reach a delete on a shape, a line or a
      // node by touch. A mouse keeps the platform's own menu.
      if (isAndroid && element && id && pointerType !== "mouse") {
        event.preventDefault()
        const held = selection.elements.has(id)
        if (!held) {
          setSelection(selectOnly("element", id))
        }
        openFor(id, false, held ? [...selection.elements] : [id])
        return
      }
      // The menu key sends a context menu with no pointer and a long press with a finger or pen sends one too. Only the first should open the menu.
      if (!id && !reported && event.button !== 2 && openOnSelection()) {
        event.preventDefault()
      }
    },
    [openFor, openOnSelection, scene, selection, setSelection],
  )

  useEffect(() => {
    if (!open) {
      return
    }
    return cameraSignal.subscribe(() => setOpen(null))
  }, [open])

  const openFromPill = useCallback(
    (id: string) => {
      setSelection(selectOnly("element", id))
      openFor(id, true)
    },
    [openFor, setSelection],
  )

  const openId = open?.id ?? null
  useEffect(() => {
    const node = openId ? nodeOf(stage.current, openId) : null
    if (!node) {
      return
    }
    node.dataset.mmMenu = ""
    return () => {
      delete node.dataset.mmMenu
    }
  }, [openId, stage])

  useEffect(() => {
    if (openId && !scene?.elements.some((element) => element.id === openId)) {
      setOpen(null)
    }
  }, [openId, scene])

  // On Android the menu closes with an animation, and it has to keep the rows it opened with until it is gone.
  if (open) lastOpen.current = open
  const drawn = open ?? (isAndroid ? lastOpen.current : null)
  const drawnId = drawn?.id ?? null
  const element = drawnId ? scene?.elements.find((candidate) => candidate.id === drawnId) : null
  const rows =
    element && element.kind !== "image"
      ? elementMenuRows(
          add !== undefined && element.kind === "node" && (drawn?.ids === undefined || drawn.ids.length === 1),
        )
      : imageMenuRows(element !== null && element !== undefined && !isImageSlot(element))

  const run = (id: string, action: ImageMenuRow) => {
    if (action === "separator") {
      return
    }
    if (action.id === "addChild" || action.id === "addSibling") {
      keepFocus.current = isAndroid
      add?.(id, action.id === "addChild" ? "child" : "sibling")
      return
    }
    if (action.id === "delete" && open?.ids) {
      remove(open.ids)
      return
    }
    if (action.id === "choose") {
      pick(id)
      return
    }
    void runImageAction({ editor, scene: () => latest.current, t }, id, action.id)
  }

  const box = drawn?.box ?? { left: 0, top: 0, width: 0, height: 0 }
  const menu = (
    <Menu open={open !== null} onOpenChange={(next) => (next ? undefined : setOpen(null))}>
      <MenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute" style={box} />
      </MenuTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="bottom"
          align={drawn?.fromPill ? "end" : "start"}
          sideOffset={6}
          collisionPadding={8}
          aria-label={t("Mindmap", "ImageOptions")}
          className={CONTENT_CLASS}
          // Returns focus to the canvas. The hidden anchor takes no key events.
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (keepFocus.current) {
              keepFocus.current = false
              return
            }
            focusCanvas(stage.current)
          }}
        >
          {rows.map((row, index) =>
            row === "separator" ? (
              <MenuSeparator key={`sep${index}`} />
            ) : (
              <MenuItem
                key={row.id}
                icon={row.icon}
                danger={row.danger}
                onSelect={() => {
                  // The lift of the press that opened the menu can land on a row.
                  if (performance.now() - openedAt.current < SETTLE_MS) {
                    return
                  }
                  if (openId) run(openId, row)
                }}
              >
                {t("Mindmap", row.label)}
              </MenuItem>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </Menu>
  )

  return { isOpen: open !== null, openOnSelection, openFromPill, onContextMenu, onPointerDownCapture, menu }
}
