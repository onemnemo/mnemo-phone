// @vitest-environment jsdom

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { installAndroidInput } from "./android-input"

vi.mock("./platform", () => ({ isAndroid: true }))

const setHandwriting = vi.fn()
let pane: HTMLElement
let editor: HTMLElement
let installCalls: unknown[][] = []

function fire(target: EventTarget, type: string, init: Record<string, unknown>): Event {
  const { timeStamp, ...rest } = init
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, rest)
  if (timeStamp !== undefined) Object.defineProperty(event, "timeStamp", { value: timeStamp })
  target.dispatchEvent(event)
  return event
}

beforeAll(() => {
  ;(window as { MnemoAndroid?: unknown }).MnemoAndroid = { setHandwriting }
  pane = document.createElement("div")
  pane.setAttribute("data-note-pane", "")
  editor = document.createElement("div")
  editor.className = "ProseMirror"
  pane.append(editor)
  document.body.append(pane)
  installAndroidInput()
  installCalls = [...setHandwriting.mock.calls]
})

afterAll(() => {
  pane.remove()
  delete (window as { MnemoAndroid?: unknown }).MnemoAndroid
})

describe("the context menu on Android", () => {
  it("drops the one a quick second tap fires", () => {
    fire(document.body, "pointerdown", { pointerType: "touch", timeStamp: 1000 })
    expect(fire(document.body, "contextmenu", { timeStamp: 1030 }).defaultPrevented).toBe(true)
  })

  it("keeps the one a long press fires", () => {
    fire(document.body, "pointerdown", { pointerType: "touch", timeStamp: 2000 })
    expect(fire(document.body, "contextmenu", { timeStamp: 2400 }).defaultPrevented).toBe(false)
  })

  it("keeps a mouse right click right after a tap", () => {
    fire(document.body, "pointerdown", { pointerType: "touch", timeStamp: 3000 })
    fire(document.body, "pointerdown", { pointerType: "mouse", timeStamp: 3100 })
    expect(fire(document.body, "contextmenu", { timeStamp: 3120 }).defaultPrevented).toBe(false)
  })

  it("keeps a context menu that reports a mouse", () => {
    fire(document.body, "pointerdown", { pointerType: "touch", timeStamp: 4000 })
    expect(fire(document.body, "contextmenu", { pointerType: "mouse", timeStamp: 4030 }).defaultPrevented).toBe(false)
  })
})

describe("pen handwriting", () => {
  beforeEach(() => setHandwriting.mockClear())

  it("turns handwriting on when installed", () => {
    expect(installCalls).toEqual([[true]])
  })

  it("turns it off over a note margin and back on over its text, once per change", () => {
    fire(pane, "pointerover", { pointerType: "pen" })
    fire(pane, "pointermove", { pointerType: "pen" })
    fire(editor, "pointermove", { pointerType: "pen" })
    fire(document.body, "pointermove", { pointerType: "touch" })

    expect(setHandwriting.mock.calls).toEqual([[false], [true]])
  })
})
