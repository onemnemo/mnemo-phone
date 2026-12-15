import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import type { PhoneStyle } from "@/lib/form-factor"
import { cn } from "@/lib/utils"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"
import { openSettings } from "@/settings/dialog-store"
import { usePaletteStore } from "@/stores/palette"

const openSearch = () => usePaletteStore.getState().toggle()

// iPhone: actions top right and a large title that shrinks into the bar on scroll.
// Android: a rounded search field across the top.
export function PhoneHeader({ style, title, compact }: { style: PhoneStyle; title: string; compact: boolean }) {
  const t = useT()
  const profile = useProfileIdentity()
  const search = t("Notes", "Search")
  const settings = t("Sidebar", "Settings")

  // The tap area is larger than the mark. The margin keeps the mark against the edge.
  const avatar = (size: number) => (
    <button type="button" aria-label={settings} onClick={() => openSettings()} className="grid size-11 shrink-0 place-items-center rounded-full" style={{ marginRight: -(44 - size) / 2 }}>
      <ProfileMark name={profile.name} colour={profile.colour} pictureUrl={profile.pictureUrl} size={size} />
    </button>
  )

  return (
    <>
      <div aria-hidden className={cn("phone-top-fade pointer-events-none fixed inset-x-0 top-0 z-20", style === "ios" ? "h-[calc(var(--phone-inset-top)+54px)]" : "h-[calc(var(--phone-inset-top)+80px)]")} />
      <header className="fixed inset-x-0 top-0 z-20 pt-[var(--phone-inset-top)]">
        {style === "ios" ? (
          <div className="relative flex h-11 items-center justify-end gap-4 px-4">
            <div
              aria-hidden={!compact}
              className="pointer-events-none absolute inset-0 grid place-items-center text-[17px] font-semibold text-ink transition-opacity"
              style={{ opacity: compact ? 1 : 0, transitionDuration: "var(--duration-normal)" }}
            >
              {title}
            </div>
            <button type="button" aria-label={search} onClick={openSearch} className="relative -mr-2 grid size-11 place-items-center text-ink-2">
              <AppIcon name="common/search" size={21} />
            </button>
            <span className="relative">{avatar(30)}</span>
          </div>
        ) : (
          <div className="px-4 pt-2">
            <div className="flex h-14 items-center gap-3.5 rounded-[28px] bg-frame-active pl-[18px] pr-3 text-ink-3">
              <button type="button" onClick={openSearch} className="flex h-full min-w-0 flex-1 items-center gap-3.5 text-left text-[16px]">
                <AppIcon name="common/search" size={20} />
                <span className="truncate">{search}</span>
              </button>
              {avatar(32)}
            </div>
          </div>
        )}
      </header>
    </>
  )
}
