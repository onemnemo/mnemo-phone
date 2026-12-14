import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import { isRowHidden, SETTINGS_SCHEMA, visibleCategories } from "./schema"
import type { SettingsRow } from "./types"

const platform = vi.hoisted(() => ({ android: false, phone: false }))
vi.mock("@/lib/form-factor", () => ({ formFactor: () => (platform.phone ? "phone" : "regular") }))
vi.mock("@/lib/platform", () => ({
  get isAndroid() {
    return platform.android
  },
  get isPhoneApp() {
    return platform.android
  },
}))

const REGISTRY = fileURLToPath(
  new URL("../../../Mnemo.Host/Settings/SettingsKeyRegistry.cs", import.meta.url),
)

function registeredKeys(): Set<string> {
  const source = readFileSync(REGISTRY, "utf8")
  return new Set([...source.matchAll(/new\("([^"]+)",\s*SettingValueKind\./g)].map((m) => m[1]))
}

function everyRow(): SettingsRow[] {
  return SETTINGS_SCHEMA.flatMap((category) =>
    category.groups.flatMap((group) => group.rows),
  )
}

describe("the settings schema", () => {
  it("names only keys the server exposes", () => {
    const exposed = registeredKeys()
    expect(exposed.size).toBeGreaterThan(20)

    const missing = everyRow()
      .filter((row): row is Extract<SettingsRow, { key: string }> => "key" in row)
      .map((row) => row.key)
      .filter((key) => !exposed.has(key))

    expect(missing).toEqual([])
  })

  it("gives every category a unique id, since the nav selects by it", () => {
    const ids = SETTINGS_SCHEMA.map((category) => category.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("gives every category an icon, so the rail has no gaps in it", () => {
    expect(SETTINGS_SCHEMA.filter((category) => !category.icon)).toEqual([])
  })

  it("leaves a bespoke page's groups empty, because they would not be rendered", () => {
    for (const category of SETTINGS_SCHEMA.filter((c) => c.page)) {
      expect(category.groups).toEqual([])
    }
  })

  it("gives every dropdown and slider option a non-empty value", () => {
    for (const row of everyRow()) {
      if (row.kind !== "dropdown" && row.kind !== "slider") continue
      if (row.localizedValues) continue
      for (const option of row.options) {
        expect(option.value ?? option.labelText ?? option.label).toBeTruthy()
      }
    }
  })

  it("points every action row at a real link, or at nothing at all", () => {
    for (const row of everyRow()) {
      if (row.kind !== "action" || !row.href) continue
      expect(row.href).toMatch(/^https:\/\//)
    }
  })

  it("gives an action row a link or something to run, never both", () => {
    for (const row of everyRow()) {
      if (row.kind !== "action") continue
      expect(row.href && row.action, `${row.id} carries both a link and an action`).toBeFalsy()
    }
  })
})

describe("isRowHidden", () => {
  const context = { developerGateUnlocked: true }

  const unwiredKeys = [
    "Markdown.BlockSpacing",
    "Markdown.LineHeight",
    "Markdown.LetterSpacing",
    "Markdown.CodeFontSize",
    "Markdown.MathFontSize",
    "Markdown.RenderMath",
    "App.EnableGamification",
  ]

  it.each(unwiredKeys)("hides %s", (key) => {
    const row = everyRow().find((r) => "key" in r && r.key === key)
    expect(row, `no row named ${key}`).toBeDefined()
    expect(isRowHidden(row as SettingsRow, context)).toBe(true)
  })

  it("does not hide a sibling row that happens to share a namespace", () => {
    const baseFontSize = everyRow().find((r) => "key" in r && r.key === "Markdown.FontSize")
    expect(baseFontSize).toBeDefined()
    expect(isRowHidden(baseFontSize as SettingsRow, context)).toBe(false)
  })

  it("still gates the developer switch behind the tap gate, not the unwired list", () => {
    const row = everyRow().find((r) => "key" in r && r.key === "App.DeveloperMode")
    expect(row).toBeDefined()
    expect(isRowHidden(row as SettingsRow, { developerGateUnlocked: false })).toBe(true)
    expect(isRowHidden(row as SettingsRow, { developerGateUnlocked: true })).toBe(false)
  })

  it("lists the Developer page only in developer mode", () => {
    const listed = (developerMode: boolean) =>
      visibleCategories({ developerGateUnlocked: true, developerMode }).map((c) => c.id)

    expect(listed(false)).not.toContain("Developer")
    expect(listed(true)).toContain("Developer")
  })

  it("keeps the ids of the Notes and Mindmaps pages, and gives Flashcards a page between them", () => {
    const modules = SETTINGS_SCHEMA.filter((c) => c.section === "modules").map((c) => c.id)
    expect(modules).toEqual(["Editor", "Flashcards", "Mindmap"])
  })

  it("holds the day start row and the review presets action on the Flashcards page", () => {
    const rows = SETTINGS_SCHEMA.find((c) => c.id === "Flashcards")!.groups.flatMap((g) => g.rows)
    expect(rows).toMatchObject([
      { kind: "custom", id: "day-start-hour" },
      { kind: "action", id: "review-presets", action: "open-review-presets" },
      { kind: "custom", id: "shared-limit" },
    ])
  })

  it("offers the editor width as a dropdown over the same four widths", () => {
    const row = everyRow().find((r) => "key" in r && r.key === "Editor.Width")
    expect(row).toMatchObject({ kind: "dropdown", localizedValues: true, defaultValue: "Wide" })
    expect((row as { options: { label: string }[] }).options.map((o) => o.label)).toEqual([
      "SuperCompact",
      "Compact",
      "Wide",
      "SuperWide",
    ])
  })

  it("has no assistant page or assistant keys", () => {
    expect(SETTINGS_SCHEMA.map((c) => c.id)).not.toContain("AITools")
    const keys = everyRow().flatMap((r) => ("key" in r ? [r.key] : []))
    expect(keys.filter((k) => k.startsWith("AI.") || k.startsWith("Chat."))).toEqual([])
    const openTo = everyRow().find((r) => "key" in r && r.key === "App.OpenTo")
    expect(JSON.stringify(openTo)).not.toContain("soma")
  })
})

describe("what Android cannot do", () => {
  afterEach(() => {
    platform.android = false
    platform.phone = false
  })
  const context = { developerGateUnlocked: true, developerMode: false }
  const logFolder = SETTINGS_SCHEMA.flatMap((c) => c.groups)
    .flatMap((g) => g.rows)
    .find((row) => "id" in row && row.id === "log-folder") as SettingsRow
  const reviewPresets = SETTINGS_SCHEMA.flatMap((c) => c.groups)
    .flatMap((g) => g.rows)
    .find((row) => row.kind === "action" && row.action === "open-review-presets") as SettingsRow

  it("hides the updates and the folder buttons on Android", () => {
    platform.android = true
    expect(visibleCategories(context).map((c) => c.id)).not.toContain("Updates")
    expect(isRowHidden(logFolder, context)).toBe(true)
  })

  it("keeps the action rows that open no folder on Android", () => {
    platform.android = true
    expect(reviewPresets).toBeDefined()
    expect(isRowHidden(reviewPresets, context)).toBe(false)
  })

  it("hides the window settings and the keyboard page in the phone apps", () => {
    platform.android = true
    platform.phone = true
    expect(visibleCategories(context).map((c) => c.id)).not.toContain("Keyboard")
    for (const key of ["App.LaunchAtStartup", "App.ConfirmExit"]) {
      expect(isRowHidden(rowWithKey(key), context)).toBe(true)
    }
    expect(isRowHidden(rowWithKey("App.OpenTo"), context)).toBe(false)
  })

  it("keeps the keyboard page on a tablet, which has the regular layout", () => {
    platform.android = true
    expect(visibleCategories(context).map((c) => c.id)).toContain("Keyboard")
    expect(isRowHidden(rowWithKey("App.LaunchAtStartup"), context)).toBe(true)
  })

  it("keeps all of them on desktop", () => {
    expect(visibleCategories(context).map((c) => c.id)).toEqual(expect.arrayContaining(["Updates", "Keyboard"]))
    expect(isRowHidden(logFolder, context)).toBe(false)
    expect(isRowHidden(rowWithKey("App.LaunchAtStartup"), context)).toBe(false)
  })
})

function rowWithKey(key: string): SettingsRow {
  const row = SETTINGS_SCHEMA.flatMap((c) => c.groups)
    .flatMap((g) => g.rows)
    .find((candidate) => "key" in candidate && candidate.key === key)
  if (!row) throw new Error(`no row ${key}`)
  return row
}
