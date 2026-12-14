import { describe, expect, it } from "vitest"

import { arcLayout, importKind, wheelChoices } from "./CreateWheel"

describe("arcLayout", () => {
  it("stacks the choices upward from the button, 76 px apart", () => {
    const spots = arcLayout(4)
    expect(spots.map((spot) => spot.y)).toEqual([-98, -174, -250, -326])
  })

  it("bows the middle of the arc toward the button and tilts the ends opposite ways", () => {
    const [first, second, third, last] = arcLayout(4)
    expect(second.x).toBeLessThan(first.x)
    expect(third.x).toBeLessThan(last.x)
    expect(Math.sign(first.r)).toBe(-Math.sign(last.r))
  })
})

describe("wheelChoices", () => {
  it("offers the three kinds, a folder and import", () => {
    expect(wheelChoices([]).map((choice) => choice.kind)).toEqual(["note", "map", "deck", "folder", "import"])
  })

  it("drops a kind whose section is hidden", () => {
    expect(wheelChoices(["maps"]).map((choice) => choice.kind)).toEqual(["note", "deck", "folder", "import"])
  })
})

describe("importKind", () => {
  it("imports the kind of the current screen", () => {
    expect(importKind("decks", [])).toBe("deck")
    expect(importKind("maps", [])).toBe("map")
  })

  it("imports the first kind still shown when opened on Home", () => {
    expect(importKind("home", [])).toBe("note")
    expect(importKind("home", ["notes"])).toBe("deck")
    expect(importKind("home", ["notes", "decks"])).toBe("map")
  })
})
