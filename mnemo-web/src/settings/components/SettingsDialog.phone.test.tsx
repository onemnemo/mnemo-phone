// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsDialog } from "@/settings/dialog-store"
import { useSettingsStore } from "@/settings/store"

import { SettingsDialog } from "./SettingsDialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/lib/form-factor", () => ({ formFactor: () => "phone" }))
vi.mock("@/i18n/useT", () => ({
  useT: () => (_namespace: string, key: string) => key,
}))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((selector: (state: { language: string }) => unknown) => selector({ language: "en" }), {
    getState: () => ({ language: "en", bundle: {} }),
  }),
}))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => null }))
vi.mock("@/profile/useProfileIdentity", () => ({
  useProfileIdentity: () => ({ name: "A", colour: "x", pictureUrl: null, storedPicture: "" }),
}))
vi.mock("@/profile/ProfileMark", () => ({ ProfileMark: () => null }))
vi.mock("@/settings/api", () => ({
  fetchSettingValues: async () => ({ values: {}, secrets: {} }),
  putSettingValue: async () => {},
}))
vi.mock("./SettingsGroupView", () => ({
  SettingsGroupView: ({ group }: { group: { id: string } }) => <div data-group={group.id} />,
}))
vi.mock("./pages/ProofingPage", () => ({ ProofingPage: () => <div data-page="proofing" /> }))
vi.mock("./pages/StorageDataPage", () => ({ StorageDataPage: () => <div data-page="storage" /> }))
vi.mock("./pages/KeyboardPage", () => ({ KeyboardPage: () => <div data-page="keyboard" /> }))

let container: HTMLElement
let root: Root

function render(page?: string) {
  act(() => useSettingsDialog.getState().openSettings(page))
  act(() => root.render(<SettingsDialog />))
}

function dialog(): HTMLElement {
  return document.querySelector<HTMLElement>('[role="dialog"][data-state="open"]')!
}

const heading = () => dialog().querySelector("h2")?.textContent
const rows = () => [...dialog().querySelectorAll("section button")].map((button) => button.textContent)

function tap(label: string) {
  const button = [...dialog().querySelectorAll("button")].find((candidate) => candidate.textContent === label)!
  act(() => button.click())
}

function press(key: string) {
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
}

beforeEach(() => {
  useSettingsStore.setState({ values: {}, secrets: {}, loaded: true, failed: false })
  useSettingsDialog.setState({ open: false, page: "General", asked: null })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("settings on a phone", () => {
  it("opens on the list of categories", () => {
    render()
    expect(heading()).toBe("Title")
    expect(rows()).toContain("General")
    expect(rows()).toContain("KeyboardCategoryTitle")
  })

  it("pushes a category as its own page and goes back to the list", () => {
    render()
    tap("KeyboardCategoryTitle")
    expect(heading()).toBe("KeyboardCategoryTitle")
    expect(dialog().querySelector('[data-page="keyboard"]')).not.toBeNull()

    tap("Title")
    expect(heading()).toBe("Title")
  })

  it("goes back on Escape from a page and closes on Escape from the list", () => {
    render()
    tap("KeyboardCategoryTitle")
    press("Escape")
    expect(heading()).toBe("Title")
    expect(useSettingsDialog.getState().open).toBe(true)

    press("Escape")
    expect(useSettingsDialog.getState().open).toBe(false)
  })

  it("opens straight on a page a link asked for", () => {
    render("Keyboard")
    expect(heading()).toBe("KeyboardCategoryTitle")
  })
})
