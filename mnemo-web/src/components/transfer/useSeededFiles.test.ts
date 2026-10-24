// @vitest-environment jsdom

import { act, createElement, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { StagedFile } from "./import-queue"
import { useSeededFiles } from "./useSeededFiles"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root

beforeEach(() => {
  root = createRoot(document.createElement("div"))
})

afterEach(() => {
  act(() => root.unmount())
})

type Add = (staged: readonly StagedFile[]) => void

function Harness({ staged, ready, add }: { staged?: StagedFile[]; ready: boolean; add: Add }) {
  useSeededFiles(staged, ready, add)
  return null
}

const render = (staged: StagedFile[] | undefined, ready: boolean, add: Add, strict = false) =>
  act(() => {
    const harness = createElement(Harness, { staged, ready, add })
    root.render(strict ? createElement(StrictMode, null, harness) : harness)
  })

const staged = (name: string): StagedFile[] => [{ stagingId: "0123456789abcdef0123456789abcdef", name, sizeBytes: 2 }]

describe("queueing the files a dialog opens with", () => {
  it("waits for the formats, then queues each list once", () => {
    const add = vi.fn()
    const files = staged("biology.mnemo")

    render(files, false, add)
    expect(add).not.toHaveBeenCalled()

    render(files, true, add)
    render(files, true, add)
    expect(add).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledWith(files)

    render(staged("chemistry.mnemo"), true, add)
    expect(add).toHaveBeenCalledTimes(2)
  })

  it("queues nothing for a dialog opened without files", () => {
    const add = vi.fn()
    render(undefined, true, add)
    render([], true, add)
    expect(add).not.toHaveBeenCalled()
  })

  it("queues once under StrictMode, whose effects run twice", () => {
    const add = vi.fn()
    const files = staged("biology.mnemo")

    render(files, true, add, true)
    render(files, true, add, true)
    expect(add).toHaveBeenCalledTimes(1)
  })

  it("calls the latest add without queueing again when only add changes", () => {
    const first = vi.fn()
    const second = vi.fn()
    const files = staged("biology.mnemo")

    render(files, true, first)
    render(files, true, second)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()

    const next = staged("chemistry.mnemo")
    render(next, true, second)
    expect(second).toHaveBeenCalledWith(next)
  })
})
