/**
 * Saves pending edits when the Android or iOS app goes to the background, where the system can end
 * the process without the close handshake a desktop window gets.
 */

import { isAndroid, isIos } from "@/lib/platform"

import { runPauseFlush } from "./shutdown"

declare global {
  interface Window {
    /** Called by the Android or iOS shell when the app goes to the background. */
    __mnemoFlush?: () => Promise<void>
  }
}

export function installPhonePause(): () => void {
  if (!isAndroid && !isIos) return () => {}

  // The shell's pause and the page going hidden arrive together, so they share one flush.
  let running: Promise<void> | null = null
  const flush = (): Promise<void> => {
    running ??= runPauseFlush().finally(() => {
      running = null
    })
    return running
  }
  const onVisibility = () => {
    if (document.visibilityState === "hidden") void flush()
  }

  window.__mnemoFlush = flush
  document.addEventListener("visibilitychange", onVisibility)
  return () => {
    document.removeEventListener("visibilitychange", onVisibility)
    if (window.__mnemoFlush === flush) delete window.__mnemoFlush
  }
}
