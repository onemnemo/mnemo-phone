// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import { StudyFrame } from "./StudyFrame"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/lib/form-factor", () => ({ formFactor: () => "phone" }))

let container: HTMLElement
let root: Root
let onReveal: Mock<() => void>

function render({ revealed = false, occlusion = false } = {}) {
  act(() =>
    root.render(
      <StudyFrame
        occlusion={occlusion}
        revealed={revealed}
        card={
          <div data-card>
            <p data-text>Front</p>
            <button type="button" data-flag>
              Flag
            </button>
            <div data-card-actions>
              <span data-gap />
            </div>
          </div>
        }
        bar={[null, null]}
        hints={[null, null]}
        onReveal={onReveal}
      />,
    ),
  )
}

function tap(selector: string) {
  act(() => container.querySelector<HTMLElement>(selector)!.click())
}

beforeEach(() => {
  onReveal = vi.fn<() => void>()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("tap to reveal on a phone", () => {
  it("reveals on a tap on the card", () => {
    render()
    tap("[data-text]")
    expect(onReveal).toHaveBeenCalledTimes(1)
  })

  it("leaves buttons and the card's action strip alone", () => {
    render()
    tap("[data-flag]")
    tap("[data-gap]")
    expect(onReveal).not.toHaveBeenCalled()
  })

  it("does nothing once revealed or on an occlusion card", () => {
    render({ revealed: true })
    tap("[data-text]")
    render({ occlusion: true })
    tap("[data-text]")
    expect(onReveal).not.toHaveBeenCalled()
  })
})
