// @vitest-environment jsdom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { installAndroidInput, isTouchContextMenu, TOUCH_MENU_MS } from "./android-input"

vi.mock("./platform", () => ({ isAndroid: false }))

function fire(target: EventTarget, type: string, init: Record<string, unknown>): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, init)
  target.dispatchEvent(event)
  return event
}

beforeAll(() => installAndroidInput())

describe("the context menu off Android", () => {
  let raised: Event[] = []
  const record = (event: Event) => {
    if (isTouchContextMenu(event)) raised.push(event)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    raised = []
    window.addEventListener("contextmenu", record)
  })

  afterEach(() => {
    window.removeEventListener("contextmenu", record)
    vi.useRealTimers()
  })

  it("keeps the system's menu after a touch and raises none of its own", () => {
    fire(document.body, "pointerdown", { pointerType: "touch", pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 10 })
    vi.advanceTimersByTime(TOUCH_MENU_MS)
    expect(raised).toHaveLength(0)
    fire(document.body, "pointerup", { pointerType: "touch", pointerId: 1 })
    expect(fire(document.body, "contextmenu", {}).defaultPrevented).toBe(false)
    vi.advanceTimersByTime(TOUCH_MENU_MS)
    expect(raised).toHaveLength(0)
  })
})
