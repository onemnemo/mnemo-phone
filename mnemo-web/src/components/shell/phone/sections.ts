import { isSessionRouteKey } from "@/app/tabs/route"
import { MODES, type Mode } from "@/components/shell/sidebar/navigation"

// The list screens that show the dock. Anything else is an item opened full screen.
export function sectionOf(routeKey: string, params: readonly string[]): Mode | null {
  if (routeKey === "overview") return "home"
  if (routeKey === "notes") return params[0] ? null : "notes"
  if (routeKey === "flashcards") return "decks"
  if (routeKey === "mindmap") return params[0] ? null : "maps"
  return null
}

// Study and test have their own close button, which also ends the session properly.
export function hasOwnChrome(routeKey: string): boolean {
  return isSessionRouteKey(routeKey)
}

// Where Back goes from an item when the tab has no history, such as after a restart.
export function parentSectionOf(routeKey: string): Mode {
  return MODES.find((entry) => entry.routes.includes(routeKey))?.value ?? "home"
}

export function sectionRoute(mode: Mode): string {
  return MODES.find((entry) => entry.value === mode)?.routes[0] ?? "overview"
}

type Entry = (typeof MODES)[number]

// Home and Notes sit left of Create, Flashcards and Mind maps right of it. A section hidden in the sidebar is left out.
export function dockSides(hidden: readonly Mode[]): { left: Entry[]; right: Entry[] } {
  const shown = MODES.filter((entry) => !hidden.includes(entry.value))
  return {
    left: shown.filter((entry) => entry.value === "home" || entry.value === "notes"),
    right: shown.filter((entry) => entry.value === "decks" || entry.value === "maps"),
  }
}
