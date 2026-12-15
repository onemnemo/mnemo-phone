// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import { useSettingsStore } from "@/settings/store"
import type { SettingValue } from "@/settings/types"
import { useDialogStore } from "@/stores/dialog"
import { typeInto } from "@/test/type-into"

import { OnboardingWizard } from "./OnboardingWizard"

vi.mock("@/lib/form-factor", () => ({ formFactor: () => "phone" }))
vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join(",")}` : key,
}))

const putTheme = vi.hoisted(() => vi.fn((_theme: string) => Promise.resolve()))
vi.mock("@/api/settings", async (original) => ({ ...(await original<object>()), putTheme }))

vi.mock("@/i18n/api", () => ({
  fetchLanguages: () => Promise.resolve([{ code: "en", nativeName: "English" }]),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let setValue: Mock<(key: string, value: SettingValue) => Promise<void>>

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  setValue = vi.fn((_key: string, _value: SettingValue) => Promise.resolve())
  useSettingsStore.setState({ values: {}, secrets: {}, loaded: true, failed: false, setValue })
  useDialogStore.setState({ queue: [] })
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <OnboardingWizard />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))
  expect(found, `no button labelled ${label}`).not.toBeUndefined()
  return found as HTMLButtonElement
}

function heading(): string {
  return container.querySelector("h1")?.textContent ?? ""
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  })
}

describe("setup on a phone", () => {
  it("walks from the welcome page to the end and records completion", async () => {
    expect(heading()).toBe("WelcomeTitle")
    expect(container.querySelector(".mnemo-eyes")).not.toBeNull()

    await click(button("WelcomeSetUp"))
    expect(heading()).toBe("NameTitle")
    expect(document.activeElement).toBe(container.querySelector("h1"))
    const field = container.querySelector<HTMLInputElement>("#onboarding-name")!
    // Focus would raise the keyboard over the page before the user asks for it.
    expect(document.activeElement).not.toBe(field)
    act(() => typeInto(field, "Sam"))

    await click(button("Continue"))
    expect(setValue).toHaveBeenCalledWith("User.DisplayName", "Sam")
    expect(heading()).toBe("LookTitle")

    await click(button("Back"))
    expect(heading()).toBe("NameTitle")
    await click(button("Continue"))
    await click(button("Continue"))
    expect(heading()).toBe("DoneTitleNamed:Sam")

    await click(button("DoneStart"))
    expect(setValue).toHaveBeenCalledWith("Onboarding.Completed", true)
  })

  it("skips straight to the app from the welcome page", async () => {
    await click(button("Skip"))
    expect(setValue).toHaveBeenCalledWith("Onboarding.Completed", true)
  })
})
