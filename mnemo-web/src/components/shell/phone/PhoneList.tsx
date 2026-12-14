import { useMemo, useState, type ReactNode } from "react"

import { useT } from "@/i18n/useT"
import { useLibraryData } from "@/library/api"
import { formatRelative } from "@/lib/relative-date"
import { cn } from "@/lib/utils"

import { groupByDate, newestFirst, topLevelOf, type DateGroup } from "./list-model"
import { PhoneRow } from "./PhoneRow"

export interface PhoneEntry {
  id: string
  folderId: string | null
  favourite: boolean
  at: string | null
  mark: ReactNode
  title: string
  // Shown before the folder and time, such as the kind on Home.
  label?: string
  badge?: string
  open: () => void
}

export interface ListQuery {
  pending: boolean
  failed: boolean
  retry: () => void
}

export function LargeTitle({ title }: { title: string | null }) {
  if (!title) return null
  return <h1 className="phone-large-title mb-2.5 px-5 text-ink">{title}</h1>
}

const GROUP_KEY: Record<DateGroup, string> = { today: "GroupToday", week: "GroupWeek", month: "GroupMonth", earlier: "GroupEarlier" }
const ALL = ""

function readFilter(key: string): string {
  try {
    return localStorage.getItem(key) ?? ALL
  } catch {
    return ALL
  }
}

// One list screen for every section: favourites, a folder filter and rows grouped by date.
export function PhoneList({
  title,
  entries,
  query,
  filterKey,
  favourites = true,
  folders: withFolders = true,
}: {
  title: string | null
  entries: readonly PhoneEntry[]
  query: ListQuery
  filterKey?: string
  favourites?: boolean
  folders?: boolean
}) {
  const t = useT()
  const library = useLibraryData()
  const [filter, setFilter] = useState(() => (filterKey ? readFilter(filterKey) : ALL))

  const tops = useMemo(
    () => (withFolders ? library.folders.filter((folder) => folder.parentId === null).sort((a, b) => a.order - b.order) : []),
    [library.folders, withFolders],
  )
  const topOf = useMemo(() => topLevelOf(library.folders), [library.folders])
  const names = useMemo(() => new Map(library.folders.map((folder) => [folder.id, folder.name])), [library.folders])
  // A folder that holds only other kinds is left out. An empty one stays, so a folder made from the wheel shows up.
  const holds = new Set(entries.flatMap((entry) => (entry.folderId === null ? [] : [topOf.get(entry.folderId)])))
  const filled = new Set(library.items.flatMap((item) => (item.folderId === null ? [] : [topOf.get(item.folderId)])))
  const used = tops.filter((folder) => holds.has(folder.id) || !filled.has(folder.id))
  const current = used.some((folder) => folder.id === filter) ? filter : ALL

  const now = new Date()
  const shown = entries.filter((entry) => current === ALL || (entry.folderId !== null && topOf.get(entry.folderId) === current)).sort(newestFirst)
  const starred = favourites ? entries.filter((entry) => entry.favourite) : []

  const choose = (id: string) => {
    setFilter(id)
    if (!filterKey) return
    try {
      localStorage.setItem(filterKey, id)
    } catch {
      // Private storage only loses the remembered filter.
    }
  }

  const meta = (entry: PhoneEntry) => {
    const folder = entry.folderId ? names.get(entry.folderId) : undefined
    const edited = entry.at ? formatRelative(entry.at, now.getTime(), t) : ""
    const parts = [entry.label, folder, edited].filter((part): part is string => !!part)
    return parts.reduce((joined, part) => (joined ? t("Phone", "Join", { 0: joined, 1: part }) : part), "")
  }

  return (
    <div className="pb-[calc(var(--phone-inset-bottom)+130px)]">
      <LargeTitle title={title} />

      {starred.length > 0 ? (
        <ul className="phone-hscroll flex gap-2.5 overflow-x-auto px-5 py-1.5" aria-label={t("Notes", "Favourites")}>
          {starred.map((entry) => (
            <li key={entry.id} className="shrink-0">
              <button
                type="button"
                onClick={entry.open}
                className="flex h-[76px] max-w-[60vw] flex-col justify-between gap-1 rounded-2xl bg-frame-hover p-3 text-left transition-colors active:bg-frame-active"
              >
                <span className="text-ink-3">{entry.mark}</span>
                <span className="truncate text-[14px] font-medium leading-[17px] text-ink">{entry.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {used.length > 0 ? (
        <div role="group" aria-label={t("Phone", "Folders")} className="phone-hscroll mb-1.5 flex gap-[22px] overflow-x-auto border-b border-line pl-5">
          {[{ id: ALL, name: t("Phone", "All") }, ...used].map((folder) => {
            const selected = folder.id === current
            return (
              <button
                key={folder.id || "all"}
                type="button"
                aria-pressed={selected}
                onClick={() => choose(folder.id)}
                className={cn(
                  "relative shrink-0 whitespace-nowrap pb-[9px] pt-2.5 text-[15px] font-medium leading-[18px] transition-colors",
                  selected ? "text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-sm after:bg-ink" : "text-ink-3",
                )}
              >
                {folder.name}
              </button>
            )
          })}
        </div>
      ) : null}

      {query.pending ? (
        <div role="status" aria-busy aria-label={t("Phone", "Loading")} className="flex flex-col">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex h-[62px] items-center gap-3.5 px-5">
              <span className="size-[22px] rounded-md bg-frame-hover" />
              <span className="flex flex-1 flex-col gap-1.5">
                <span className="h-3.5 rounded bg-frame-hover" style={{ width: `${70 - i * 9}%` }} />
                <span className="h-2.5 w-1/3 rounded bg-frame-hover" />
              </span>
            </div>
          ))}
        </div>
      ) : query.failed && entries.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3 px-5 py-7">
          <p className="text-[15px] font-medium text-ink">{t("Library", "LoadFailedTitle")}</p>
          <p className="text-[14px] text-ink-3">{t("Library", "LoadFailedDescription")}</p>
          <button type="button" onClick={query.retry} className="rounded-full bg-frame-hover px-4 py-2 text-[15px] font-medium text-ink active:bg-frame-active">
            {t("Common", "Retry")}
          </button>
        </div>
      ) : shown.length === 0 && !query.failed ? (
        <p className="px-5 py-7 text-[15px] text-ink-3">{t("Library", "Empty")}</p>
      ) : (
        <>
          {query.failed ? (
            <div role="alert" className="mx-5 mt-2 flex items-center gap-3 rounded-xl bg-frame-hover px-3.5 py-2.5">
              <p className="min-w-0 flex-1 text-[14px] text-ink-2">{t("Phone", "SomeFailed")}</p>
              <button type="button" onClick={query.retry} className="shrink-0 text-[14px] font-medium text-ink">
                {t("Common", "Retry")}
              </button>
            </div>
          ) : null}
          {groupByDate(shown, now).map(({ group, entries: rows }) => (
          <section key={group} aria-labelledby={`phone-group-${group}`}>
            <h2 id={`phone-group-${group}`} className="px-5 pb-1 pt-4 text-[13px] font-semibold text-ink-3">{t("Phone", GROUP_KEY[group])}</h2>
            {rows.map((entry) => (
              <PhoneRow key={entry.id} mark={entry.mark} title={entry.title} meta={meta(entry)} badge={entry.badge} onOpen={entry.open} />
            ))}
          </section>
          ))}
        </>
      )}
    </div>
  )
}
