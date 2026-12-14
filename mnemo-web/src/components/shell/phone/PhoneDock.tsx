import { useLayoutEffect, useRef, useState } from "react"

import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { MODES, readNavigation, type Mode } from "@/components/shell/sidebar/navigation"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { useCreateWheel } from "./CreateWheel"
import { dockSides } from "./sections"

const ITEM_PX = 46

type Entry = (typeof MODES)[number]

export function PhoneDock({ section, folded, onReselect }: { section: Mode; folded: boolean; onReselect: () => void }) {
  const t = useT()
  const grid = useRef<HTMLDivElement>(null)
  const [indicator, setIndicator] = useState<number | null>(null)
  const [hidden] = useState(() => readNavigation().hidden)
  const { left, right } = dockSides(hidden)
  const wheel = useCreateWheel(section, hidden)
  const away = folded || wheel.open

  useLayoutEffect(() => {
    const place = () => {
      const on = grid.current?.querySelector<HTMLElement>(`[data-section="${section}"]`)
      setIndicator(on ? on.offsetLeft + (on.offsetWidth - ITEM_PX) / 2 : null)
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [section])

  const item = (entry: Entry) => {
    const current = entry.value === section
    const label = t("Sidebar", entry.label)
    return (
      <button
        key={entry.value}
        type="button"
        data-section={entry.value}
        aria-label={label}
        aria-current={current ? "page" : undefined}
        onClick={() => (current ? onReselect() : navigate(entry.routes[0]))}
        className={cn(
          "relative grid place-items-center rounded-full transition-[color,transform] active:scale-[0.86]",
          current ? "text-ink" : "text-ink-3",
        )}
        style={{ width: ITEM_PX, height: ITEM_PX, transitionDuration: "var(--duration-normal)" }}
      >
        <AppIcon name={entry.icon} size={22} />
      </button>
    )
  }

  const columns = [...left.map(() => "1fr"), "1.5fr", ...right.map(() => "1fr")].join(" ")

  return (
    <>
      <nav
        aria-label={t("Phone", "Sections")}
        data-folded={folded || undefined}
        data-menu-open={wheel.open || undefined}
        className="phone-dock fixed bottom-[var(--phone-dock-bottom)] right-4 z-30 h-[60px] overflow-hidden rounded-[30px] bg-surface-float ring-1 ring-line"
      >
        <div
          ref={grid}
          inert={away}
          className="phone-dock-grid absolute inset-y-0 right-0 grid items-center justify-items-center px-2"
          style={{ gridTemplateColumns: columns }}
        >
          {indicator === null ? null : (
            <span
              aria-hidden
              className="pointer-events-none absolute left-0 rounded-full bg-frame-active"
              style={{
                top: (60 - ITEM_PX) / 2,
                width: ITEM_PX,
                height: ITEM_PX,
                transform: `translateX(${indicator}px)`,
                transition: "transform var(--duration-slow) var(--ease-out)",
              }}
            />
          )}
          {left.map(item)}
          <span />
          {right.map(item)}
        </div>
        <button
          type="button"
          aria-label={t("Common", "Create")}
          {...wheel.buttonProps}
          className="phone-dock-create absolute left-1/2 top-1/2 grid touch-none place-items-center rounded-[23px] bg-accent"
        >
          <span className="phone-dock-plus grid size-6 place-items-center rounded-full bg-canvas text-accent">
            <AppIcon name="common/plus" size={14} />
          </span>
        </button>
      </nav>
      {wheel.overlay}
    </>
  )
}
