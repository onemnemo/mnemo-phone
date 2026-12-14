// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { installPhonePause } from "./phone-pause"
import { onShutdown } from "./shutdown"

const platform = vi.hoisted(() => ({ android: true, ios: false }))
vi.mock("@/lib/platform", () => ({
  get isAndroid() {
    return platform.android
  },
  get isIos() {
    return platform.ios
  },
}))

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  platform.android = true
  platform.ios = false
})

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state })
  document.dispatchEvent(new Event("visibilitychange"))
}

describe("the phone pause flush", () => {
  it("waits for every save and leaves a study session running", async () => {
    let finish = () => {}
    const save = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    const endSession = vi.fn(async () => {})
    cleanups.push(onShutdown(save), onShutdown(endSession, { onPause: false }), installPhonePause())

    let done = false
    const flushed = window.__mnemoFlush!().then(() => (done = true))
    await Promise.resolve()
    expect(save).toHaveBeenCalledTimes(1)
    expect(done).toBe(false)

    finish()
    await flushed
    expect(done).toBe(true)
    expect(endSession).not.toHaveBeenCalled()
  })

  it("flushes when the page goes hidden", async () => {
    const save = vi.fn(async () => {})
    cleanups.push(onShutdown(save), installPhonePause())

    setVisibility("hidden")
    await Promise.resolve()
    expect(save).toHaveBeenCalledTimes(1)
    setVisibility("visible")
  })

  it("installs the same flush in the iOS app", async () => {
    platform.android = false
    platform.ios = true
    const save = vi.fn(async () => {})
    cleanups.push(onShutdown(save), installPhonePause())

    await window.__mnemoFlush!()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it("installs nothing on the desktop", () => {
    platform.android = false
    const save = vi.fn(async () => {})
    cleanups.push(onShutdown(save), installPhonePause())

    expect(window.__mnemoFlush).toBeUndefined()
    setVisibility("hidden")
    expect(save).not.toHaveBeenCalled()
    setVisibility("visible")
  })
})
