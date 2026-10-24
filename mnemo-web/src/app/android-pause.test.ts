// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { installAndroidPause } from "./android-pause"
import { onShutdown } from "./shutdown"

const platform = vi.hoisted(() => ({ android: true }))
vi.mock("@/lib/platform", () => ({
  get isAndroid() {
    return platform.android
  },
}))

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  platform.android = true
})

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state })
  document.dispatchEvent(new Event("visibilitychange"))
}

describe("the Android pause flush", () => {
  it("waits for every save and leaves a study session running", async () => {
    let finish = () => {}
    const save = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    const endSession = vi.fn(async () => {})
    cleanups.push(onShutdown(save), onShutdown(endSession, { onPause: false }), installAndroidPause())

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
    cleanups.push(onShutdown(save), installAndroidPause())

    setVisibility("hidden")
    await Promise.resolve()
    expect(save).toHaveBeenCalledTimes(1)
    setVisibility("visible")
  })

  it("installs nothing off Android", () => {
    platform.android = false
    const save = vi.fn(async () => {})
    cleanups.push(onShutdown(save), installAndroidPause())

    expect(window.__mnemoFlush).toBeUndefined()
    setVisibility("hidden")
    expect(save).not.toHaveBeenCalled()
    setVisibility("visible")
  })
})
