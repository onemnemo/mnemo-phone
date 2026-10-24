// Long press timing and scroll blocking, so a drag can run on a finger or a pen.

import { isAndroid } from "../platform"

/** How long a finger rests before a press becomes a drag. */
export const LONG_PRESS_MS = 350

/** Finger travel, in px, that turns a pending long-press into a scroll instead. */
export const LONG_PRESS_SLOP = 8

/**
 * Keeps the browser from taking the gesture as a scroll. A non-passive listener is the only
 * way to cancel touchmove, and only until scrolling has begun. Returns the remover.
 */
function blockTouchScroll(): () => void {
  const stop = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault()
  }
  window.addEventListener("touchmove", stop, { passive: false })
  return () => {
    window.removeEventListener("touchmove", stop)
  }
}

/**
 * Arms a press. With `wait`, a finger holds only after LONG_PRESS_MS so a swipe still scrolls;
 * otherwise the press holds at once. A pen, and a finger once held, block touch scrolling.
 */
export function holdPress(pointerType: string, wait: boolean): { held: () => boolean; release: () => void } {
  if (!isAndroid) return { held: () => true, release: () => {} }
  let held = !wait
  let unblock = pointerType === "pen" ? blockTouchScroll() : null
  const timer = wait
    ? setTimeout(() => {
        held = true
        unblock ??= blockTouchScroll()
      }, LONG_PRESS_MS)
    : undefined
  return {
    held: () => held,
    release: () => {
      clearTimeout(timer)
      unblock?.()
    },
  }
}
