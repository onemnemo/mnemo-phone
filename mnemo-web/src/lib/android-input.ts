import { LONG_PRESS_MS } from "./dnd/touch-hold"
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

// Android fires contextmenu on the second tap of a double tap. Only a press held this long is a long press.
function installTouchContextMenu(): void {
  let downAt = 0
  window.addEventListener(
    "pointerdown",
    (event) => {
      downAt = event.pointerType === "mouse" ? 0 : event.timeStamp
    },
    true,
  )
  window.addEventListener(
    "contextmenu",
    (event) => {
      if ((event as Partial<PointerEvent>).pointerType === "mouse") return
      if (!downAt || event.timeStamp - downAt >= LONG_PRESS_MS) return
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
