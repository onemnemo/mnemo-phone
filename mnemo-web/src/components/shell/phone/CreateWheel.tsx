import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { Mode } from "@/components/shell/sidebar/navigation"
import { useT } from "@/i18n/useT"
import { useCreateLibraryFolder } from "@/library/api"
import { useFolderActions } from "@/library/folder-actions"
import { openImportOf } from "@/library/transfer"
import { toast } from "@/stores/toast"
import type { LibraryKind } from "@/library/types"

type Choice = LibraryKind | "folder" | "import"

interface ChoiceEntry {
  kind: Choice
  ns: string
  label: string
  icon: string
  tone: string
}

const ALL_CHOICES: readonly ChoiceEntry[] = [
  { kind: "note", ns: "Library", label: "NewPage", icon: "sidebar/pages", tone: "var(--tone-blue)" },
  { kind: "map", ns: "Library", label: "NewMap", icon: "sidebar/nodes", tone: "var(--tone-green)" },
  { kind: "deck", ns: "Library", label: "NewDeck", icon: "sidebar/cards", tone: "var(--tone-amber)" },
  { kind: "folder", ns: "Library", label: "NewFolder", icon: "folder", tone: "var(--ink-3)" },
  { kind: "import", ns: "Sidebar", label: "Import", icon: "sidebar/import", tone: "var(--ink-3)" },
]

const MODE_OF_KIND: Record<LibraryKind, Mode> = { note: "notes", deck: "decks", map: "maps" }
const KIND_OF_MODE: Record<Exclude<Mode, "home">, LibraryKind> = { notes: "note", decks: "deck", maps: "map" }

// Import brings in the kind of the screen it was opened on. From Home it is the first kind still shown.
export function importKind(section: Mode, hidden: readonly Mode[]): LibraryKind {
  if (section !== "home") return KIND_OF_MODE[section]
  const first = (["notes", "decks", "maps"] as const).find((mode) => !hidden.includes(mode))
  return first ? KIND_OF_MODE[first] : "note"
}

const HOLD_MS = 260
const DRAG_PX = 10
const PICK_MS = 220
const REACH_PX = 70

// The choices sit on a gentle arc rising from the button, and the labels tilt with it.
export function arcLayout(count: number): { x: number; y: number; r: number }[] {
  const radius = 300
  const gap = 76
  const first = -98
  const middle = first - (gap * (count - 1)) / 2
  return Array.from({ length: count }, (_, i) => {
    const y = first - gap * i
    const dy = y - middle
    const x = -34 + (radius - Math.sqrt(radius * radius - dy * dy))
    const r = ((-Math.asin(dy / radius) * 180) / Math.PI) * 0.55
    return { x, y, r }
  })
}

// A section the user hid in the sidebar is hidden here too.
export function wheelChoices(hidden: readonly Mode[]): readonly ChoiceEntry[] {
  return ALL_CHOICES.filter((choice) => !(choice.kind in MODE_OF_KIND) || !hidden.includes(MODE_OF_KIND[choice.kind as LibraryKind]))
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
}

interface Press {
  x: number
  y: number
  wasOpen: boolean
  moved: boolean
  held: boolean
}

// Tap opens the wheel and a tap on a choice picks it. Press, drag to a choice and release picks in one gesture.
export function useCreateWheel(section: Mode, hidden: readonly Mode[]) {
  const t = useT()
  const actions = useFolderActions({ filter: "all", folders: [], items: [] })
  const createFolder = useCreateLibraryFolder()
  const choices = wheelChoices(hidden)
  const layout = arcLayout(choices.length)
  const [open, setOpen] = useState(false)
  const [hot, setHot] = useState<Choice | null>(null)
  const [dragging, setDragging] = useState(false)
  const [picked, setPicked] = useState(false)
  // Read by the pointer handlers, which can run before the state above re-renders.
  const hotRef = useRef<Choice | null>(null)
  const press = useRef<Press | null>(null)
  const holdTimer = useRef<number | undefined>(undefined)
  const pickTimer = useRef<number | undefined>(undefined)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const items = useRef(new Map<Choice, HTMLButtonElement>())
  const focusOnOpen = useRef(false)

  const setHotChoice = (choice: Choice | null) => {
    hotRef.current = choice
    setHot(choice)
  }

  const close = useCallback((refocus = false) => {
    setOpen(false)
    hotRef.current = null
    setHot(null)
    setDragging(false)
    setPicked(false)
    if (refocus) trigger.current?.focus()
  }, [])

  const show = (withFocus: boolean) => {
    focusOnOpen.current = withFocus
    setOpen(true)
  }

  useEffect(
    () => () => {
      window.clearTimeout(holdTimer.current)
      window.clearTimeout(pickTimer.current)
    },
    [],
  )

  const firstChoice = choices[0]?.kind
  useEffect(() => {
    if (!open) return
    if (focusOnOpen.current && firstChoice) items.current.get(firstChoice)?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(true)
    }
    // Everything behind the scrim leaves the tab order while the wheel is up.
    const behind = document.querySelectorAll<HTMLElement>("[data-phone-behind]")
    for (const el of behind) el.inert = true
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("keydown", onKey)
      for (const el of behind) el.inert = false
    }
  }, [open, close, firstChoice])

  const pick = (kind: Choice) => {
    if (pickTimer.current !== undefined) return
    setHotChoice(kind)
    setPicked(true)
    pickTimer.current = window.setTimeout(() => {
      pickTimer.current = undefined
      // A new item opens full screen. A folder or import keeps this screen, so focus goes back to Create.
      if (kind === "folder") {
        close(true)
        createFolder.mutate({ name: t("Library", "NewFolder"), parentId: null }, { onSuccess: () => toast.success(t("Phone", "FolderCreated")) })
      } else if (kind === "import") {
        close(true)
        openImportOf(importKind(section, hidden))
      } else {
        close()
        actions.create(kind, null)
      }
    }, reducedMotion() ? 0 : PICK_MS)
  }

  const nearest = (x: number, y: number): Choice | null => {
    let best: Choice | null = null
    let bestDistance = Infinity
    for (const [kind, el] of items.current) {
      const rect = el.getBoundingClientRect()
      const distance = Math.hypot((x - (rect.left + rect.width / 2)) * 0.6, y - (rect.top + rect.height / 2))
      if (distance < bestDistance) {
        bestDistance = distance
        best = kind
      }
    }
    return bestDistance < REACH_PX ? best : null
  }

  const end = (cancelled: boolean) => {
    const current = press.current
    if (!current) return
    window.clearTimeout(holdTimer.current)
    press.current = null
    setDragging(false)
    if (cancelled) return close()
    if (current.moved || current.held) {
      if (hotRef.current) pick(hotRef.current)
      else if (current.moved) close()
      else setHotChoice(null)
      return
    }
    if (current.wasOpen) close()
    else show(false)
  }

  const buttonProps = {
    ref: trigger,
    "aria-expanded": open,
    "aria-haspopup": "menu" as const,
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // A pointer the browser no longer tracks cannot be captured. The press still works without it.
      }
      const wasOpen = open
      window.clearTimeout(holdTimer.current)
      press.current = { x: event.clientX, y: event.clientY, wasOpen, moved: false, held: false }
      holdTimer.current = window.setTimeout(() => {
        if (press.current && !press.current.wasOpen) {
          press.current.held = true
          show(false)
          setDragging(true)
        }
      }, HOLD_MS)
    },
    onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => {
      const current = press.current
      if (!current) return
      if (!current.moved && Math.hypot(event.clientX - current.x, event.clientY - current.y) > DRAG_PX) {
        current.moved = true
        show(false)
        setDragging(true)
      }
      if (current.moved || current.held) setHotChoice(nearest(event.clientX, event.clientY))
    },
    onPointerUp: () => end(false),
    onPointerCancel: () => end(true),
    // Keyboards and switch access send a click with no pointer press before it.
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (event.detail !== 0) return
      if (open) close(true)
      else show(true)
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "ArrowUp" && !open) {
        event.preventDefault()
        show(true)
      }
    },
  }

  const moveFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const order = choices.map((choice) => items.current.get(choice.kind)).filter((el): el is HTMLButtonElement => !!el)
    const at = order.indexOf(document.activeElement as HTMLButtonElement)
    // The arc rises from the button, so up moves away from it.
    const step = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0
    if (step === 0 || order.length === 0) return
    event.preventDefault()
    const next = at === -1 ? (step > 0 ? 0 : order.length - 1) : (at + step + order.length) % order.length
    order[next]?.focus()
  }

  const overlay = (
    <>
      <div aria-hidden className="phone-wheel-scrim fixed inset-0 z-[29]" data-open={open || undefined} onClick={() => close(true)} />
      <div
        role="menu"
        aria-label={t("Common", "Create")}
        aria-hidden={!open}
        className="phone-wheel fixed z-[31]"
        data-open={open || undefined}
        data-dragging={dragging || undefined}
        data-picked={picked || undefined}
        onKeyDown={moveFocus}
      >
        {choices.map((choice, i) => {
          const spot = layout[i]
          return (
            <button
              key={choice.kind}
              type="button"
              role="menuitem"
              tabIndex={open ? 0 : -1}
              ref={(el) => {
                if (el) items.current.set(choice.kind, el)
                else items.current.delete(choice.kind)
              }}
              data-hot={hot === choice.kind || undefined}
              onClick={() => pick(choice.kind)}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") setHotChoice(choice.kind)
              }}
              className="phone-wheel-item absolute left-0 top-0 grid place-items-center rounded-full bg-surface-float ring-1 ring-line"
              style={
                {
                  "--i": i,
                  "--last": choices.length - 1,
                  "--x": `${spot.x.toFixed(1)}px`,
                  "--y": `${spot.y}px`,
                  "--r": `${spot.r.toFixed(1)}deg`,
                  "--c": choice.tone,
                } as CSSProperties
              }
            >
              <span className="phone-wheel-label absolute top-1/2 whitespace-nowrap rounded-full border border-transparent px-3 py-1.5 text-[16px] font-medium text-ink-2">
                {t(choice.ns, choice.label)}
              </span>
              <AppIcon name={choice.icon} size={24} />
            </button>
          )
        })}
      </div>
    </>
  )

  return { open, buttonProps, overlay }
}
