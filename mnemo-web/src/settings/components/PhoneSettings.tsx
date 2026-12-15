import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { SearchField } from "@/components/ui/search-field"
import { useT } from "@/i18n/useT"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"

import type { SettingsCategory } from "../types"
import { SECTION_LABELS, SECTION_ORDER } from "./nav-sections"

/**
 * Settings on a phone, laid out as the iOS Settings app: a grouped list of categories, each pushed
 * as a page of its own.
 */
export function PhoneSettings({
  categories,
  open,
  title,
  query,
  onQueryChange,
  onSubmitQuery,
  onOpen,
  onBack,
  onDone,
  children,
}: {
  categories: SettingsCategory[]
  /** The category page on screen, or null for the list. */
  open: string | null
  title: string
  query: string
  onQueryChange: (next: string) => void
  onSubmitQuery: () => void
  onOpen: (id: string) => void
  onBack: () => void
  onDone: () => void
  /** The open page, or the search results while a query is typed. */
  children: ReactNode
}) {
  const t = useT()
  const listing = open === null
  const searching = query.trim().length > 0

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="grid h-14 flex-none grid-cols-[minmax(64px,1fr)_minmax(0,auto)_minmax(64px,1fr)] items-center px-2">
        {listing ? (
          <span />
        ) : (
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 items-center gap-0.5 justify-self-start pr-2 text-[17px] text-ink-2 active:text-ink"
          >
            <AppIcon name="common/chevron-left" size={22} />
            {t("Settings", "Title")}
          </button>
        )}
        <h2 className="truncate text-center text-[17px] font-semibold text-ink">{listing ? t("Settings", "Title") : title}</h2>
        <button
          type="button"
          onClick={onDone}
          className="h-11 justify-self-end px-2 text-[17px] font-semibold text-accent"
        >
          {t("Common", "Done")}
        </button>
      </header>

      <div key={open ?? "list"} className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
        {listing ? (
          <>
            <SearchField
              className="mb-2 mt-1"
              value={query}
              onChange={onQueryChange}
              onEnter={onSubmitQuery}
              placeholder={t("Settings", "SearchPlaceholder")}
            />
            {searching ? children : <CategoryList categories={categories} onOpen={onOpen} />}
          </>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

function CategoryList({ categories, onOpen }: { categories: SettingsCategory[]; onOpen: (id: string) => void }) {
  const t = useT()
  return SECTION_ORDER.map((section) => {
    const inSection = categories.filter((category) => category.section === section)
    if (inSection.length === 0) return null
    const label = t("Settings", SECTION_LABELS[section])
    return (
      <section key={section} aria-label={label} className="mt-5">
        <h3 className="px-4 pb-1.5 text-[13px] text-ink-3">{label}</h3>
        <div className="divide-y divide-line-soft overflow-hidden rounded-xl bg-frame">
          {inSection.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => onOpen(category.id)}
              className="flex h-12 w-full items-center gap-3 px-4 text-left text-[17px] text-ink active:bg-frame-active"
            >
              <span aria-hidden className="grid size-6 flex-none place-items-center text-ink-2">
                {category.id === "Profile" ? <ProfileIcon /> : <AppIcon name={category.icon} size={20} />}
              </span>
              <span className="min-w-0 flex-1 truncate">{t("Settings", category.title)}</span>
              <AppIcon name="common/chevron-right" size={18} className="text-ink-4" />
            </button>
          ))}
        </div>
      </section>
    )
  })
}

function ProfileIcon() {
  const profile = useProfileIdentity()
  return <ProfileMark name={profile.name} colour={profile.colour} pictureUrl={profile.pictureUrl} size={22} />
}
