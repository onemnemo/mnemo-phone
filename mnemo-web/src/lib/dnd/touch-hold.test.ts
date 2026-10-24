// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { holdPress, LONG_PRESS_MS } from "./touch-hold"

const platform = vi.hoisted(() => ({ android: true }))
vi.mock("../platform", () => ({
  get isAndroid() {
    return platform.android
  },
}))

function touchmove(): Event {
  const event = new Event("touchmove", { bubbles: true, cancelable: true })
  window.dispatchEvent(event)
  return event
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("holdPress", () => {
  it("holds a waiting finger only after the long press time and blocks scrolling until released", () => {
    const press = holdPress("touch", true)

    vi.advanceTimersByTime(LONG_PRESS_MS - 1)
    expect(press.held()).toBe(false)
    expect(touchmove().defaultPrevented).toBe(false)

    vi.advanceTimersByTime(1)
    expect(press.held()).toBe(true)
    expect(touchmove().defaultPrevented).toBe(true)

    press.release()
    expect(touchmove().defaultPrevented).toBe(false)
  })

  it("never holds a finger released before the long press time", () => {
    const press = holdPress("touch", true)
    press.release()
    vi.advanceTimersByTime(LONG_PRESS_MS * 2)

    expect(press.held()).toBe(false)
    expect(touchmove().defaultPrevented).toBe(false)
  })

  it("holds at once without a wait, and a pen blocks scrolling from the start", () => {
    const pen = holdPress("pen", false)
    expect(pen.held()).toBe(true)
    expect(touchmove().defaultPrevented).toBe(true)
    pen.release()
    expect(touchmove().defaultPrevented).toBe(false)

    const mouse = holdPress("mouse", false)
    expect(mouse.held()).toBe(true)
    expect(touchmove().defaultPrevented).toBe(false)
    mouse.release()
  })
})

describe("holdPress on desktop", () => {
  it("holds every press at once and never blocks scrolling", () => {
    platform.android = false
    try {
      for (const pointerType of ["touch", "pen"]) {
        const press = holdPress(pointerType, true)
        expect(press.held()).toBe(true)
        expect(touchmove().defaultPrevented).toBe(false)
        press.release()
      }
    } finally {
      platform.android = true
    }
  })
})
