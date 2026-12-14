// Folder id to the top-level folder it sits under, so a folder filter shows its whole subtree.
// A cycle stops at the folder where it repeats, and a missing parent counts as top level.
export function topLevelOf(folders: readonly { id: string; parentId: string | null }[]): Map<string, string> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const top = new Map<string, string>()
  for (const folder of folders) {
    let current = folder
    const seen = new Set<string>([folder.id])
    while (current.parentId) {
      const parent = byId.get(current.parentId)
      if (!parent || seen.has(parent.id)) break
      current = parent
      seen.add(parent.id)
    }
    top.set(folder.id, current.id)
  }
  return top
}

export type DateGroup = "today" | "week" | "month" | "earlier"

// Groups by local calendar day, as the notes apps on both phones do. An unknown date goes last.
export function dateGroupOf(at: string | null, now: Date): DateGroup {
  const value = at ? new Date(at).getTime() : NaN
  if (Number.isNaN(value)) return "earlier"
  // Built from dates, not by taking away milliseconds, so a daylight saving change cannot move a boundary.
  const daysBack = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime()
  if (value >= daysBack(0)) return "today"
  if (value >= daysBack(7)) return "week"
  if (value >= daysBack(30)) return "month"
  return "earlier"
}

// Entries arrive sorted newest first. Each group keeps that order and empty groups are left out.
export function groupByDate<T extends { at: string | null }>(entries: readonly T[], now: Date): { group: DateGroup; entries: T[] }[] {
  const groups: { group: DateGroup; entries: T[] }[] = []
  for (const entry of entries) {
    const group = dateGroupOf(entry.at, now)
    const last = groups[groups.length - 1]
    if (last?.group === group) last.entries.push(entry)
    else groups.push({ group, entries: [entry] })
  }
  return groups
}

// The lists mix timestamps from several DTOs, so compare instants rather than strings. Unknown dates go last.
export function newestFirst(a: { at: string | null }, b: { at: string | null }): number {
  const left = a.at ? Date.parse(a.at) : NaN
  const right = b.at ? Date.parse(b.at) : NaN
  if (Number.isNaN(left)) return Number.isNaN(right) ? 0 : 1
  if (Number.isNaN(right)) return -1
  return right - left
}
