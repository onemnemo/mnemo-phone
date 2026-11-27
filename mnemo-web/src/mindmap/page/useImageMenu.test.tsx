// @vitest-environment jsdom

import { act, useRef } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { cameraSignal } from "../canvas/camera-signal"
import type { MindmapEditor } from "../edit/useMindmapEditor"
import { EMPTY_SELECTION, selectOnly, type Selection } from "../interaction/selection"
import type { MindmapDocument } from "../model/document"
import type { MindmapOp } from "../model/ops"
import type { Scene } from "../model/scene"
import { estimateWidth, measurersFrom } from "../scene/measure"
import { projectScene } from "../scene/project"

import { imageMenuRows, useImageMenu } from "./useImageMenu"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))

import { raiseTouchContextMenu } from "@/lib/android-input"

const platform = vi.hoisted(() => ({ android: false }))
vi.mock("../../lib/platform", () => ({
  get isAndroid() {
    return platform.android
  },
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DOCUMENT: MindmapDocument = {
  id: "m",
  elements: [
    { id: "slot", kind: "image", content: { $type: "canvasImage", assetId: "" }, x: 0, y: 0, width: 240, height: 160 },
    { id: "pic", kind: "image", content: { $type: "canvasImage", assetId: "a.png" }, x: 300, y: 0, width: 200, height: 100 },
    { id: "n", kind: "node", content: { $type: "text", text: "n" }, x: 0, y: 300, width: 80, height: 30 },
  ],
}

const SCENE: Scene = projectScene(DOCUMENT, { templates: [], defaultTemplateId: "", measurers: measurersFrom(estimateWidth) })

let container: HTMLElement
let root: Root
let applied: MindmapOp[][]
let picked: string[]
let selected: Selection
let menu: ReturnType<typeof useImageMenu>
let removed: (readonly string[])[]

const editor = {
  apply: vi.fn(async (ops: MindmapOp[]) => {
    applied.push(ops)
    return {}
  }),
} as unknown as MindmapEditor

let add: ((id: string, where: "child" | "sibling") => void) | undefined

function Harness({ selection, loaded = true }: { selection: Selection; loaded?: boolean }) {
  const stage = useRef<HTMLDivElement>(null)
  menu = useImageMenu({
    stage,
    scene: SCENE,
    selection,
    setSelection: (next) => {
      selected = next
    },
    editor,
    pick: (id) => picked.push(id),
    remove: (ids) => removed.push(ids),
    add,
  })
  if (!loaded) {
    return <p>Loading</p>
  }
  return (
    <div ref={stage} onContextMenu={menu.onContextMenu} onPointerDownCapture={menu.onPointerDownCapture}>
      <div data-mm-canvas tabIndex={-1} />
      {SCENE.elements.map((element) => (
        <div key={element.id} className="mm-node" data-mm-id={element.id}>
          <span data-testid={element.id} />
          {element.id === "pic" ? <button type="button" data-mm-chrome="imageMenu" /> : null}
        </div>
      ))}
      {menu.menu}
    </div>
  )
}

function render(selection: Selection = EMPTY_SELECTION, loaded = true): void {
  act(() => root.render(<Harness selection={selection} loaded={loaded} />))
}

function rightClick(id: string): MouseEvent {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })
  act(() => {
    container.querySelector(`[data-testid="${id}"]`)!.dispatchEvent(event)
  })
  return event
}

function longPress(id: string, pointerType = "touch"): MouseEvent {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
  Object.defineProperty(event, "pointerType", { value: pointerType })
  act(() => {
    container.querySelector(`[data-testid="${id}"]`)!.dispatchEvent(event)
  })
  return event
}

function items(): string[] {
  return [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? "")
}

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  applied = []
  picked = []
  removed = []
  selected = EMPTY_SELECTION
  add = undefined
})

afterEach(() => {
  platform.android = false
  act(() => root.unmount())
  container.remove()
})

describe("the rows an image offers", () => {
  it("offers the picture's actions on a filled image and only a way in or out on an empty one", () => {
    const ids = (filled: boolean) => imageMenuRows(filled).map((row) => (row === "separator" ? "-" : row.id))
    expect(ids(true)).toEqual(["replace", "crop", "-", "copy", "download", "-", "remove", "delete"])
    expect(ids(false)).toEqual(["choose", "-", "delete"])
  })
})

describe("the menu on a node by touch", () => {
  beforeEach(() => {
    platform.android = true
  })

  it("opens with only Delete on a long press, selecting the node", () => {
    render()
    const event = longPress("n", "pen")

    expect(event.defaultPrevented).toBe(true)
    expect(selected).toEqual(selectOnly("element", "n"))
    expect(items()).toEqual(["Delete"])
  })

  it("opens with only Delete for the menu a held finger raises, whatever pointer was last reported", () => {
    render()
    act(() => raiseTouchContextMenu(container.querySelector('[data-testid="n"]')!, 10, 10))

    expect(selected).toEqual(selectOnly("element", "n"))
    expect(items()).toEqual(["Delete"])
  })

  it("leaves the focus in the new node's field after Child, rather than handing it to the canvas", async () => {
    const field = document.createElement("input")
    document.body.appendChild(field)
    add = () => field.focus()
    render()
    act(() => raiseTouchContextMenu(container.querySelector('[data-testid="n"]')!, 10, 10))
    expect(items()).toEqual(["AddChild", "AddSibling", "Delete"])
    const spy = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1000)
    act(() => {
      ;(document.querySelector('[role="menuitem"]') as HTMLElement).click()
    })
    spy.mockRestore()
    // The menu hands its focus back on a timer once it has gone.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

    expect(items()).toEqual([])
    expect(document.activeElement).toBe(field)
    field.remove()
  })

  it("deletes the whole selection when the pressed element is one of several", () => {
    const both = { ...selectOnly("element", "n"), elements: new Set(["n", "pic"]) } as Selection
    render(both)
    longPress("n")
    const spy = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1000)
    act(() => {
      ;(document.querySelector('[role="menuitem"]') as HTMLElement).click()
    })
    spy.mockRestore()

    expect([...removed[0]!].sort()).toEqual(["n", "pic"])
  })

  it("ignores a row chosen by the lift of the press that opened it", () => {
    const spy = vi.spyOn(performance, "now").mockReturnValue(1000)
    render()
    longPress("n")
    act(() => {
      ;(document.querySelector('[role="menuitem"]') as HTMLElement).click()
    })
    spy.mockRestore()
    expect(removed).toEqual([])
  })

  it("remembers a touch press on a map that was still loading when the hook mounted", () => {
    render(EMPTY_SELECTION, false)
    render()
    const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true })
    Object.defineProperty(down, "pointerType", { value: "touch" })
    act(() => {
      container.querySelector('[data-testid="n"]')!.dispatchEvent(down)
    })
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
    act(() => {
      container.querySelector('[data-testid="n"]')!.dispatchEvent(event)
    })

    expect(event.defaultPrevented).toBe(true)
    expect(items()).toEqual(["Delete"])
  })

  it("leaves a mouse right click on a node to the platform", () => {
    render()
    const event = rightClick("n")
    expect(event.defaultPrevented).toBe(false)
    expect(items()).toEqual([])
  })
})

describe("the menu on a node on desktop", () => {
  it("leaves a pen or finger long press to the platform menu", () => {
    render()
    for (const pointerType of ["pen", "touch"]) {
      expect(longPress("n", pointerType).defaultPrevented).toBe(false)
    }
    expect(items()).toEqual([])
  })
})

describe("the focus after a row on desktop", () => {
  it("goes back to the canvas when the menu closes", async () => {
    render()
    rightClick("slot")
    act(() => {
      ;(document.querySelector('[role="menuitem"]') as HTMLElement).click()
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

    expect(items()).toEqual([])
    expect(document.activeElement).toBe(container.querySelector("[data-mm-canvas]"))
  })
})

describe("the image menu", () => {
  it("opens on a right click, selecting the image first", () => {
    render()
    const event = rightClick("pic")

    expect(event.defaultPrevented).toBe(true)
    expect(selected).toEqual(selectOnly("element", "pic"))
    expect(items()).toEqual([
      "ImageReplace",
      "ImageCrop",
      "ImageCopy",
      "ImageDownload",
      "ImageRemove",
      "Delete",
    ])
  })

  it("offers Choose image on an empty image, which opens the picker", () => {
    render()
    rightClick("slot")
    expect(items()).toEqual(["ImageChoose", "Delete"])

    act(() => {
      ;(document.querySelector('[role="menuitem"]') as HTMLElement).click()
    })
    expect(picked).toEqual(["slot"])
  })

  it("opens from the options pill, selecting the picture and holding the pill up until it closes", () => {
    render()
    act(() => menu.openFromPill("pic"))
    const pic = container.querySelector<HTMLElement>('[data-mm-id="pic"]')!

    expect(selected).toEqual(selectOnly("element", "pic"))
    expect(items()).toContain("ImageCrop")
    expect(pic.hasAttribute("data-mm-menu")).toBe(true)

    act(() => cameraSignal.emit())
    expect(items()).toEqual([])
    expect(pic.hasAttribute("data-mm-menu")).toBe(false)
  })

  it("leaves a right click on anything else to the page", () => {
    render()
    const event = rightClick("n")

    expect(event.defaultPrevented).toBe(false)
    expect(items()).toEqual([])
  })

  it("opens on the one selected image for the menu key", () => {
    render(selectOnly("element", "pic"))
    let opened = false
    act(() => {
      opened = menu.openOnSelection()
    })

    expect(opened).toBe(true)
    expect(items()).toHaveLength(6)
  })

  it("opens on the selected image for a keyboard context menu on the canvas, not for a long press", () => {
    render(selectOnly("element", "pic"))
    const press = (pointerType: string | undefined) => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 0 })
      Object.defineProperty(event, "pointerType", { value: pointerType })
      act(() => {
        container.firstElementChild!.dispatchEvent(event)
      })
      return event
    }

    expect(press("touch").defaultPrevented).toBe(false)
    expect(press("pen").defaultPrevented).toBe(false)
    expect(menu.isOpen).toBe(false)

    expect(press(undefined).defaultPrevented).toBe(true)
    expect(menu.isOpen).toBe(true)
  })

  it("leaves a context menu on a control to the control", () => {
    render(selectOnly("element", "pic"))
    const button = document.createElement("button")
    container.firstElementChild!.append(button)
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 0 })
    act(() => {
      button.dispatchEvent(event)
    })

    expect(event.defaultPrevented).toBe(false)
    expect(menu.isOpen).toBe(false)
  })

  it("does not open for the menu key when the selection is not one image", () => {
    render(selectOnly("element", "n"))
    let opened = true
    act(() => {
      opened = menu.openOnSelection()
    })

    expect(opened).toBe(false)
    expect(menu.isOpen).toBe(false)
  })

  it("closes when the camera moves", () => {
    render()
    rightClick("pic")
    expect(menu.isOpen).toBe(true)

    act(() => cameraSignal.emit())
    expect(menu.isOpen).toBe(false)
  })

  it("turns a picture back into an empty image in one edit", async () => {
    render()
    rightClick("pic")
    const remove = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (item) => item.textContent === "ImageRemove",
    )!
    await act(async () => {
      remove.click()
      await Promise.resolve()
    })

    expect(applied).toEqual([
      [
        { op: "set", id: "pic", content: { $type: "canvasImage", assetId: "" }, wh: [240, 160] },
        { op: "move", id: "pic", xy: [280, -30], pin: false },
      ],
    ])
  })
})
