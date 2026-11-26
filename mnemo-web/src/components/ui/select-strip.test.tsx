// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SelectStrip } from "./select-strip"

const platform = vi.hoisted(() => ({ android: false }))
vi.mock("@/lib/platform", () => ({
  get isAndroid() {
    return platform.android
  },
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  platform.android = false
  document.body.replaceChildren()
})

function strip(): HTMLElement {
  const container = document.createElement("div")
  document.body.appendChild(container)
  act(() => createRoot(container).render(<SelectStrip onToggle={() => {}}>box</SelectStrip>))
  return container.querySelector("[data-row-check]") as HTMLElement
}

describe("SelectStrip", () => {
  it("keeps a finger in the column from scrolling the list on Android", () => {
    platform.android = true
    expect(strip().classList.contains("touch-none")).toBe(true)
  })

  it("leaves touch scrolling alone on desktop", () => {
    expect(strip().classList.contains("touch-none")).toBe(false)
  })
})
