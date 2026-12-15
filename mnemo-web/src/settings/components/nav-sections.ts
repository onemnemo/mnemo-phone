import type { SettingsSection } from "../types"

export const SECTION_LABELS: Record<SettingsSection, string> = {
  you: "NavYou",
  app: "NavApp",
  modules: "NavModules",
  advanced: "NavAdvanced",
}

export const SECTION_ORDER: SettingsSection[] = ["you", "app", "modules", "advanced"]
