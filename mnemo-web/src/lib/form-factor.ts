export type FormFactor = "phone" | "regular"
export type PhoneStyle = "ios" | "android"

// A touch screen whose short side is phone sized. A phone turned sideways stays a phone.
export const PHONE_QUERY = "(pointer: coarse) and (max-width: 599px), (pointer: coarse) and (max-height: 499px)"

// Touch-only Windows laptops also report a coarse pointer, so a packaged build trusts the
// query only inside a phone shell.
const PHONE_SHELLS = new Set(["android", "ios"])

const FORCED_FACTOR = /[?&]formFactor=(phone|regular)\b/
const FORCED_STYLE = /[?&]phoneStyle=(ios|android)\b/

function forced<T extends string>(pattern: RegExp): T | null {
  if (!import.meta.env.DEV || typeof location === "undefined") return null
  const hit = pattern.exec(location.search)
  return hit ? (hit[1] as T) : null
}

function hostPlatform(): string | undefined {
  return (globalThis as { __MNEMO_PLATFORM__?: string }).__MNEMO_PLATFORM__
}

export function detectFormFactor(env: { dev: boolean; platform: string | undefined; matches: boolean }): FormFactor {
  if (!env.matches) return "regular"
  return env.dev || (env.platform !== undefined && PHONE_SHELLS.has(env.platform)) ? "phone" : "regular"
}

let launch: FormFactor | null = null

// Read once per launch, so a rotation or a split view resize never swaps the shell under an open note.
export function formFactor(): FormFactor {
  if (launch) return launch
  const matches = typeof window !== "undefined" && !!window.matchMedia?.(PHONE_QUERY).matches
  launch = forced<FormFactor>(FORCED_FACTOR) ?? detectFormFactor({ dev: import.meta.env.DEV, platform: hostPlatform(), matches })
  return launch
}

export function resetFormFactorForTests(): void {
  launch = null
}

// iPadOS reports itself as a Mac, so a Mac with touch points is an iPad.
export function readPhoneStyle(): PhoneStyle {
  const style = forced<PhoneStyle>(FORCED_STYLE)
  if (style) return style
  const platform = hostPlatform()
  if (platform === "ios" || platform === "android") return platform
  if (typeof navigator === "undefined") return "android"
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return "ios"
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1 ? "ios" : "android"
}
