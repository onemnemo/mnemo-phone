import { isAndroid } from "./platform"

const PEN_SCROLL_SLOP = 6
const OWN_GESTURE = "input, textarea, select, canvas, [data-mm-canvas], .touch-none, .ProseMirror"
const NOTE_PANE = "[data-note-pane]"
const WRITABLE = ".ProseMirror, input, textarea"

interface AndroidBridge {
  setHandwriting(on: boolean): void
}

function scrollableAncestor(start: Element | null): HTMLElement | null {
  for (let el = start; el && el !== document.documentElement; el = el.parentElement) {
    if (!(el instanceof HTMLElement)) continue
    const overflowY = getComputedStyle(el).overflowY
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight) return el
  }
  return null
}

// Android treats a pen drag like a mouse drag, so it selects or draws instead of scrolling.
// This scrolls the nearest scrollable ancestor with the pen the way a finger would.
function installPenScroll(): void {
  let target: HTMLElement | null = null
  let pointerId = -1
  let lastX = 0
  let lastY = 0
  let startX = 0
  let startY = 0
  let scrolling = false

  const reset = () => {
    target = null
    pointerId = -1
    scrolling = false
  }

  document.addEventListener(
    "pointerdown",
    (event) => {
      reset()
      if (event.pointerType !== "pen" || event.button !== 0) return
      const element = event.target instanceof Element ? event.target : null
      if (!element || element.closest(OWN_GESTURE)) return
      target = scrollableAncestor(element)
      if (!target) return
      pointerId = event.pointerId
      startX = lastX = event.clientX
      startY = lastY = event.clientY
    },
    true,
  )
  document.addEventListener(
    "pointermove",
    (event) => {
      if (!target || event.pointerId !== pointerId) return
      if (!scrolling) {
        if (Math.hypot(event.clientX - startX, event.clientY - startY) < PEN_SCROLL_SLOP) return
        scrolling = true
        window.getSelection()?.removeAllRanges()
      }
      target.scrollTop -= event.clientY - lastY
      target.scrollLeft -= event.clientX - lastX
      lastX = event.clientX
      lastY = event.clientY
      event.preventDefault()
    },
    { capture: true, passive: false },
  )
  document.addEventListener("pointerup", reset, true)
  document.addEventListener("pointercancel", reset, true)
  document.addEventListener(
    "selectstart",
    (event) => {
      if (scrolling) event.preventDefault()
    },
    true,
  )
}

// Tells the shell, from pen hover, whether the next stroke may start handwriting. In a note the
// pen writes over text and acts as a finger everywhere else, so the margins scroll.
function installPenHandwriting(): void {
  const bridge = (window as { MnemoAndroid?: AndroidBridge }).MnemoAndroid
  if (!bridge) return
  let current = true
  // The shell keeps its last state across a page reload, so start both sides from the same place.
  bridge.setHandwriting(true)

  const onHover = (event: PointerEvent) => {
    if (event.pointerType !== "pen" || !(event.target instanceof Element)) return
    const on = !event.target.closest(NOTE_PANE) || !!event.target.closest(WRITABLE)
    if (on === current) return
    current = on
    bridge.setHandwriting(on)
  }
  document.addEventListener("pointerover", onHover, true)
  document.addEventListener("pointermove", onHover, true)
}

/** How long a still finger or pen rests before it asks for the context menu. */
export const TOUCH_MENU_MS = 500

/** Travel, in px, that turns a pending long press into a scroll or a drag instead. */
const TOUCH_MENU_SLOP = 8

/** How long after the lift a held menu still ignores the window losing focus. */
const HELD_MENU_GRACE_MS = 400

const touchMenus = new WeakSet<Event>()

/** True for a context menu raised by a held finger or pen rather than by a mouse or a key. */
export function isTouchContextMenu(event: Event): boolean {
  return touchMenus.has(event)
}

/** Raises the context menu a long press stands for, at a point, on whatever is there. */
export function raiseTouchContextMenu(target: Element, x: number, y: number): void {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 2 })
  touchMenus.add(event)
  target.dispatchEvent(event)
}

// Android raises contextmenu after a touch on its own terms (on the second tap of a double tap, after a
// selection, on a long press) and the event does not say a finger was behind it. So after a touch or pen
// press the system's own is dropped, and a press held still raises one of ours instead.
function installTouchContextMenu(): void {
  let lastInput: "touch" | "other" = "other"
  let hold: { pointerId: number; x: number; y: number; target: Element; timer: ReturnType<typeof setTimeout> } | null = null
  // Android's own long press lands after ours and moves the focus out of the menu, and a menu closes on that.
  let menuHeld = false
  let release: ReturnType<typeof setTimeout> | undefined

  const cancel = () => {
    if (hold) clearTimeout(hold.timer)
    hold = null
  }

  window.addEventListener(
    "pointerdown",
    (event) => {
      cancel()
      clearTimeout(release)
      menuHeld = false
      // A pen's barrel button is a right click, and keeps the system's menu.
      lastInput = event.pointerType !== "mouse" && event.button === 0 ? "touch" : "other"
      if (lastInput !== "touch" || !event.isPrimary || !(event.target instanceof Element)) return
      const { pointerId, clientX: x, clientY: y } = event
      const target = event.target
      const timer = setTimeout(() => {
        hold = null
        menuHeld = true
        raiseTouchContextMenu(target.isConnected ? target : (document.elementFromPoint(x, y) ?? document.body), x, y)
      }, TOUCH_MENU_MS)
      hold = { pointerId, x, y, target, timer }
    },
    true,
  )
  window.addEventListener(
    "pointermove",
    (event) => {
      if (hold && event.pointerId === hold.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > TOUCH_MENU_SLOP) cancel()
    },
    true,
  )
  const lift = () => {
    cancel()
    if (!menuHeld) return
    clearTimeout(release)
    release = setTimeout(() => {
      menuHeld = false
    }, HELD_MENU_GRACE_MS)
  }
  window.addEventListener("pointerup", lift, true)
  window.addEventListener("pointercancel", lift, true)
  window.addEventListener(
    "blur",
    (event) => {
      if (menuHeld && !(event.target instanceof Element)) event.stopImmediatePropagation()
    },
    true,
  )
  window.addEventListener(
    "dismissableLayer.focusOutside",
    (event) => {
      if (!menuHeld) return
      event.preventDefault()
      const left = (event as CustomEvent<{ originalEvent?: FocusEvent }>).detail?.originalEvent?.relatedTarget
      if (!(left instanceof HTMLElement)) return
      // Only into a menu that is still up: a row that already ran may have opened a field to type in.
      setTimeout(() => {
        if (menuHeld && left.isConnected && left.closest('[role="menu"]')) left.focus({ preventScroll: true })
      }, 0)
    },
    true,
  )
  window.addEventListener("scroll", cancel, true)
  window.addEventListener(
    "keydown",
    () => {
      lastInput = "other"
    },
    true,
  )
  window.addEventListener(
    "contextmenu",
    (event) => {
      if (lastInput !== "touch" || touchMenus.has(event)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true,
  )
}

/** Page-wide pen and touch fixes for the Android app. Does nothing anywhere else. */
export function installAndroidInput(): void {
  if (!isAndroid) return
  installPenScroll()
  installPenHandwriting()
  installTouchContextMenu()
}
