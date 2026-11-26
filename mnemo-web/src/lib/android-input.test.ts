// @vitest-environment jsdom

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { installAndroidInput, isTouchContextMenu, TOUCH_MENU_MS } from "./android-input"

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
    fire(document.body, "pointerup", { pointerType: "touch", pointerId: 1 })
    window.removeEventListener("contextmenu", record)
    vi.useRealTimers()
  })

  const touch = (type: string, x = 10, y = 10) =>
    fire(document.body, type, { pointerType: "touch", pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y })

  it("drops the one the system fires after a tap, however late", () => {
    touch("pointerdown")
    touch("pointerup")
    expect(fire(document.body, "contextmenu", {}).defaultPrevented).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(fire(document.body, "contextmenu", { pointerType: "mouse" }).defaultPrevented).toBe(true)
  })

  it("raises its own once a finger has rested long enough", () => {
    touch("pointerdown")
    vi.advanceTimersByTime(TOUCH_MENU_MS - 1)
    expect(raised).toHaveLength(0)
    vi.advanceTimersByTime(1)

    expect(raised).toHaveLength(1)
    expect(raised[0].defaultPrevented).toBe(false)
    expect((raised[0] as MouseEvent).button).toBe(2)
  })

  it("raises nothing for a finger that lifts or moves off first", () => {
    touch("pointerdown")
    touch("pointerup")
    touch("pointerdown")
    touch("pointermove", 30, 10)
    vi.advanceTimersByTime(TOUCH_MENU_MS * 2)
    expect(raised).toHaveLength(0)
  })

  it("keeps the menu a held finger raised through the window losing focus, until just after the lift", () => {
    const blurs: Event[] = []
    const onBlur = (event: Event) => blurs.push(event)
    window.addEventListener("blur", onBlur)
    touch("pointerdown")
    window.dispatchEvent(new Event("blur"))
    expect(blurs).toHaveLength(1)

    touch("pointerup")
    touch("pointerdown")
    vi.advanceTimersByTime(TOUCH_MENU_MS)
    window.dispatchEvent(new Event("blur"))
    touch("pointerup")
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new Event("blur"))
    expect(blurs).toHaveLength(1)

    vi.advanceTimersByTime(400)
    window.dispatchEvent(new Event("blur"))
    expect(blurs).toHaveLength(2)
    window.removeEventListener("blur", onBlur)
  })

  it("lets a focused element's own blur through while the menu is held", () => {
    const field = document.createElement("input")
    document.body.append(field)
    field.focus()
    const onBlur = vi.fn()
    field.addEventListener("blur", onBlur)
    touch("pointerdown")
    vi.advanceTimersByTime(TOUCH_MENU_MS)
    field.blur()
    expect(onBlur).toHaveBeenCalledTimes(1)
    field.remove()
  })

  it("keeps a menu a held finger or pen raised open when the system moves the focus out of it", () => {
    const menu = document.createElement("div")
    menu.setAttribute("role", "menu")
    const item = document.createElement("button")
    menu.append(item)
    const outside = document.createElement("button")
    document.body.append(menu, outside)
    const focusOutside = () => {
      const original = new FocusEvent("focusin", { relatedTarget: item })
      const event = new CustomEvent("dismissableLayer.focusOutside", { bubbles: false, cancelable: true, detail: { originalEvent: original } })
      outside.dispatchEvent(event)
      return event
    }

    for (const pointerType of ["touch", "pen"]) {
      fire(document.body, "pointerdown", { pointerType, pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 10 })
      vi.advanceTimersByTime(TOUCH_MENU_MS)
      outside.focus()
      expect(focusOutside().defaultPrevented).toBe(true)
      vi.advanceTimersByTime(0)
      expect(document.activeElement).toBe(item)
      fire(document.body, "pointerup", { pointerType, pointerId: 1 })
      vi.advanceTimersByTime(500)
      expect(focusOutside().defaultPrevented).toBe(false)
    }
    menu.remove()
    outside.remove()
  })

  it("keeps a mouse right click right after a tap", () => {
    touch("pointerdown")
    touch("pointerup")
    fire(document.body, "pointerdown", { pointerType: "mouse", button: 2 })
    expect(fire(document.body, "contextmenu", {}).defaultPrevented).toBe(false)
  })

  it("keeps a menu the keyboard asks for after a tap", () => {
    touch("pointerdown")
    touch("pointerup")
    fire(document.body, "keydown", { key: "F10", shiftKey: true })
    expect(fire(document.body, "contextmenu", {}).defaultPrevented).toBe(false)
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
