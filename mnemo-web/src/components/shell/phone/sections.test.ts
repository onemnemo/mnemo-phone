import { describe, expect, it } from "vitest"

import { dockSides, hasOwnChrome, parentSectionOf, sectionOf, sectionRoute } from "./sections"

describe("sectionOf", () => {
  it("shows the dock on the four list screens", () => {
    expect(sectionOf("overview", [])).toBe("home")
    expect(sectionOf("notes", [])).toBe("notes")
    expect(sectionOf("flashcards", [])).toBe("decks")
    expect(sectionOf("mindmap", [])).toBe("maps")
  })

  it("opens an item full screen", () => {
    expect(sectionOf("notes", ["n1"])).toBeNull()
    expect(sectionOf("mindmap", ["m1"])).toBeNull()
    expect(sectionOf("flashcard-deck", ["d1"])).toBeNull()
    expect(sectionOf("trash", [])).toBeNull()
  })
})

describe("hasOwnChrome", () => {
  it("leaves study and test to their own close button", () => {
    expect(hasOwnChrome("flashcard-session")).toBe(true)
    expect(hasOwnChrome("flashcard-test")).toBe(true)
    expect(hasOwnChrome("flashcard-deck")).toBe(false)
  })
})

describe("parentSectionOf", () => {
  it("goes back to the section an item belongs to", () => {
    expect(sectionRoute(parentSectionOf("flashcard-session"))).toBe("flashcards")
    expect(sectionRoute(parentSectionOf("notes"))).toBe("notes")
    expect(sectionRoute(parentSectionOf("trash"))).toBe("overview")
  })
})

describe("dockSides", () => {
  it("puts Home and Notes left and the other two right", () => {
    const { left, right } = dockSides([])
    expect(left.map((entry) => entry.value)).toEqual(["home", "notes"])
    expect(right.map((entry) => entry.value)).toEqual(["decks", "maps"])
  })

  it("leaves out a section hidden in the sidebar", () => {
    const { left, right } = dockSides(["decks"])
    expect([...left, ...right].map((entry) => entry.value)).toEqual(["home", "notes", "maps"])
  })
})
