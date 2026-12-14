import { afterEach, describe, expect, it, vi } from "vitest"

import { detectFormFactor, formFactor, readPhoneStyle, resetFormFactorForTests } from "./form-factor"

describe("detectFormFactor", () => {
  it("keeps the regular layout when the screen is not a phone", () => {
    expect(detectFormFactor({ dev: true, platform: "android", matches: false })).toBe("regular")
  })

  it("uses the phone layout inside a phone shell", () => {
    expect(detectFormFactor({ dev: false, platform: "android", matches: true })).toBe("phone")
    expect(detectFormFactor({ dev: false, platform: "ios", matches: true })).toBe("phone")
  })

  it("keeps a narrow desktop touchscreen on the regular layout in a packaged build", () => {
    expect(detectFormFactor({ dev: false, platform: "desktop", matches: true })).toBe("regular")
    expect(detectFormFactor({ dev: false, platform: undefined, matches: true })).toBe("regular")
  })

  it("trusts the screen alone in a dev build", () => {
    expect(detectFormFactor({ dev: true, platform: undefined, matches: true })).toBe("phone")
  })
})

describe("formFactor", () => {
  afterEach(() => {
    resetFormFactorForTests()
    vi.unstubAllGlobals()
  })

  it("keeps the launch answer when the screen changes", () => {
    let matches = true
    vi.stubGlobal("window", { matchMedia: () => ({ matches }) })
    expect(formFactor()).toBe("phone")
    matches = false
    expect(formFactor()).toBe("phone")
  })
})

describe("readPhoneStyle", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("follows the platform the host reports", () => {
    vi.stubGlobal("__MNEMO_PLATFORM__", "ios")
    expect(readPhoneStyle()).toBe("ios")
  })

  it("reads an iPhone from the user agent", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 })
    expect(readPhoneStyle()).toBe("ios")
  })

  it("reads an iPad that reports itself as a Mac", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 5 })
    expect(readPhoneStyle()).toBe("ios")
  })

  it("draws Android otherwise", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Linux; Android 14)", platform: "Linux armv8l", maxTouchPoints: 5 })
    expect(readPhoneStyle()).toBe("android")
  })
})
