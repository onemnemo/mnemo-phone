import { MAC_PATTERN } from "@/keybinds/chord"

export type WindowPlatform = "mac" | "windows" | "linux"

const FORCED = /[?&]platform=(mac|windows|linux)\b/

// A dev build can force one with ?platform=.
export function windowPlatform(): WindowPlatform {
  if (import.meta.env.DEV && typeof location !== "undefined") {
    const forced = FORCED.exec(location.search)
    if (forced) return forced[1] as WindowPlatform
  }
  if (typeof navigator === "undefined") return "windows"
  const hint = `${navigator.platform || ""} ${navigator.userAgent}`
  if (MAC_PATTERN.test(hint)) return "mac"
  if (/Linux|X11|CrOS/.test(hint) && !/Android/.test(hint)) return "linux"
  return "windows"
}

const hostPlatform = typeof window !== "undefined" ? (window as { __MNEMO_PLATFORM__?: string }).__MNEMO_PLATFORM__ : undefined

/** True inside the Android app, where the system owns the window and its controls. */
export const isAndroid: boolean = hostPlatform === "android"

/** True inside the iOS app. */
export const isIos: boolean = hostPlatform === "ios"

/** True inside either phone app, where a store updates the app and there is no file manager to open a folder in. */
export const isPhoneApp: boolean = isAndroid || isIos
