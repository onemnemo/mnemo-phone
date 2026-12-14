import { describe, expect, it } from "vitest"

import { dateGroupOf, groupByDate, newestFirst, topLevelOf } from "./list-model"

describe("topLevelOf", () => {
  it("maps every folder to the root of its subtree", () => {
    const top = topLevelOf([
      { id: "a", parentId: null },
      { id: "b", parentId: "a" },
      { id: "c", parentId: "b" },
      { id: "d", parentId: null },
    ])
    expect(Object.fromEntries(top)).toEqual({ a: "a", b: "a", c: "a", d: "d" })
  })

  it("treats a folder whose parent is missing as top level", () => {
    expect(topLevelOf([{ id: "x", parentId: "gone" }]).get("x")).toBe("x")
  })

  it("stops on a cycle instead of looping", () => {
    const top = topLevelOf([
      { id: "a", parentId: "b" },
      { id: "b", parentId: "a" },
    ])
    expect(top.get("a")).toBe("b")
    expect(top.get("b")).toBe("a")
  })
})

describe("dateGroupOf", () => {
  const now = new Date(2026, 11, 14, 15, 0)

  it("uses local calendar days", () => {
    expect(dateGroupOf(new Date(2026, 11, 14, 0, 5).toISOString(), now)).toBe("today")
    expect(dateGroupOf(new Date(2026, 11, 13, 23, 55).toISOString(), now)).toBe("week")
    expect(dateGroupOf(new Date(2026, 11, 1).toISOString(), now)).toBe("month")
    expect(dateGroupOf(new Date(2026, 9, 1).toISOString(), now)).toBe("earlier")
  })

  it("keeps the week boundary on a calendar day across a daylight saving change", () => {
    // Europe moves its clocks on the last Sunday of March. The check holds in any time zone.
    const after = new Date(2026, 2, 31, 12, 0)
    expect(dateGroupOf(new Date(2026, 2, 24, 0, 30).toISOString(), after)).toBe("week")
    expect(dateGroupOf(new Date(2026, 2, 23, 23, 30).toISOString(), after)).toBe("month")
  })

  it("puts a missing or broken date last", () => {
    expect(dateGroupOf(null, now)).toBe("earlier")
    expect(dateGroupOf("not a date", now)).toBe("earlier")
  })
})

describe("newestFirst", () => {
  it("compares instants, not strings", () => {
    const entries = [{ at: "2026-12-14T10:00:00Z" }, { at: "2026-12-14T10:30:00.1234567Z" }, { at: "2026-12-14T12:15:00+02:00" }, { at: null }]
    expect([...entries].sort(newestFirst).map((entry) => entry.at)).toEqual([
      "2026-12-14T10:30:00.1234567Z",
      "2026-12-14T12:15:00+02:00",
      "2026-12-14T10:00:00Z",
      null,
    ])
  })
})

describe("groupByDate", () => {
  it("keeps order inside groups and drops empty groups", () => {
    const now = new Date(2026, 11, 14, 15, 0)
    const entries = [
      { id: 1, at: new Date(2026, 11, 14, 10).toISOString() },
      { id: 2, at: new Date(2026, 11, 14, 9).toISOString() },
      { id: 3, at: new Date(2026, 8, 1).toISOString() },
      { id: 4, at: null },
    ].sort(newestFirst)
    const groups = groupByDate(entries, now)
    expect(groups.map((g) => [g.group, g.entries.map((e) => e.id)])).toEqual([
      ["today", [1, 2]],
      ["earlier", [3, 4]],
    ])
  })
})
