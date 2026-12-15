import { useCallback, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from "react"

import { forgetRouteMemory } from "@/app/route-memory"
import { useHashRoute, navigate } from "@/app/router"
import { resolveRoute } from "@/app/routes"
import { canStep } from "@/app/tabs/model"
import { tabs, useTabs } from "@/app/tabs/store"
import { RouteErrorBoundary } from "@/components/error/RouteErrorBoundary"
import { AppIcon } from "@/components/icon/AppIcon"
import { usePageBarSlots } from "@/components/shell/pagebar/page-bar-store"
import { MODES } from "@/components/shell/sidebar/navigation"
import { ToastHost } from "@/components/shell/ToastHost"
import { useT } from "@/i18n/useT"
import { readPhoneStyle } from "@/lib/form-factor"
import { trackKeyboardInset } from "@/lib/keyboard-inset"
import { cn } from "@/lib/utils"
import { useTrail } from "@/nav/trail"

import { PhoneDock } from "./PhoneDock"
import { PhoneHeader } from "./PhoneHeader"
import { PhoneDecks, PhoneHome, PhoneMaps, PhoneNotes } from "./PhoneSections"
import { hasOwnChrome, parentSectionOf, sectionOf, sectionRoute } from "./sections"
import "./phone.css"

// Section screens get the header and the dock. Items open full screen with a back bar.
export function PhoneShell() {
  const hash = useHashRoute()
  const resolved = useMemo(() => resolveRoute(hash), [hash])
  const section = sectionOf(resolved.key, resolved.params)

  // Sheets end above the iOS keyboard, which covers the page rather than resizing it.
  useLayoutEffect(trackKeyboardInset, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.formFactor = "phone"
    return () => {
      delete root.dataset.formFactor
    }
  }, [])

  return (
    <div className="phone-shell relative h-dvh overflow-hidden bg-canvas" data-phone-style={readPhoneStyle()}>
      {section ? (
        <SectionScreen key={section} section={section} />
      ) : (
        <ItemScreen hash={hash} resolved={resolved} />
      )}
      <div className="phone-toasts pointer-events-none absolute inset-x-0 top-0">
        <ToastHost />
      </div>
    </div>
  )
}

type Resolved = ReturnType<typeof resolveRoute>

type Section = NonNullable<ReturnType<typeof sectionOf>>

const SCREENS: Record<Section, (props: { title: string | null }) => React.JSX.Element> = {
  home: PhoneHome,
  notes: PhoneNotes,
  decks: PhoneDecks,
  maps: PhoneMaps,
}

function Screen({ section, title }: { section: Section; title: string | null }) {
  const Body = SCREENS[section]
  return <Body title={title} />
}

function SectionScreen({ section }: { section: Section }) {
  const t = useT()
  const style = readPhoneStyle()
  const scroller = useRef<HTMLElement>(null)
  const last = useRef(0)
  const [compact, setCompact] = useState(false)
  const [folded, setFolded] = useState(false)
  const entry = MODES.find((mode) => mode.value === section)
  const title = entry ? t("Sidebar", entry.label) : ""

  // The dock folds while the list moves down and comes back on the way up.
  const onScroll = (event: UIEvent<HTMLElement>) => {
    const el = event.currentTarget
    const y = el.scrollTop
    const max = el.scrollHeight - el.clientHeight
    setCompact(style === "ios" && y > 44)
    if (y < 24) setFolded(false)
    else if (y > last.current + 4 && y < max - 2) setFolded(true)
    else if (y < last.current - 8) setFolded(false)
    if (Math.abs(y - last.current) > 4 || y < 24) last.current = y
  }

  const toTop = () => scroller.current?.scrollTo({ top: 0, behavior: "smooth" })

  return (
    <>
      <div data-phone-behind className="contents">
        <PhoneHeader style={style} title={title} compact={compact} />
      </div>
      <main ref={scroller} onScroll={onScroll} data-phone-behind className="phone-section-scroll h-full overflow-y-auto">
        <Screen section={section} title={style === "ios" ? title : null} />
      </main>
      <div aria-hidden className="phone-bottom-fade pointer-events-none fixed inset-x-0 bottom-0 z-10" data-folded={folded || undefined} />
      <PhoneDock section={section} folded={folded} onReselect={toTop} />
    </>
  )
}

const LARGE_TITLE_ROUTES = new Set(["notes", "flashcard-deck"])
// About where the page's own title has passed under the bar.
const LARGE_TITLE_SCROLL = 56

function ItemScreen({ hash, resolved }: { hash: string; resolved: Resolved }) {
  const t = useT()
  const trail = useTrail()
  const canBack = useTabs((state) => canStep(state, -1))
  const title = trail?.[trail.length - 1]?.label ?? ""
  const back = () => (canBack ? tabs.back() : navigate(sectionRoute(parentSectionOf(resolved.key))))
  const setSlot = usePageBarSlots((state) => state.setSlot)
  const actionsRef = useCallback((element: HTMLElement | null) => setSlot("actions", element), [setSlot])

  // Pages with a large title of their own show the bar title only once that one scrolls away, as iOS does.
  const largeTitle = LARGE_TITLE_ROUTES.has(resolved.key)
  const [scrolled, setScrolled] = useState(false)
  const [scrolledOn, setScrolledOn] = useState(hash)
  if (scrolledOn !== hash) {
    setScrolledOn(hash)
    setScrolled(false)
  }
  // Pages scroll inside their own containers, and scroll does not bubble, so this listens in capture.
  const onScrollCapture = (event: UIEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    // Sheets portalled out of the page still reach here through the React tree.
    if (!event.currentTarget.contains(target)) return
    // A wide table or code block scrolls sideways inside the page. Only the page's own scroller counts.
    if (target.clientHeight < event.currentTarget.clientHeight / 2) return
    const next = target.scrollTop > LARGE_TITLE_SCROLL
    if (next !== scrolled) setScrolled(next)
  }
  const showTitle = !largeTitle || scrolled

  return (
    <div className="flex h-full flex-col pt-[var(--phone-inset-top)]">
      {hasOwnChrome(resolved.key) ? null : (
        <header
          className={cn(
            "flex h-11 shrink-0 items-center gap-1 border-b px-2 transition-colors",
            showTitle && largeTitle ? "border-line-soft" : "border-transparent",
          )}
        >
          <button type="button" aria-label={t("Common", "Back")} onClick={back} className="grid size-11 place-items-center rounded-full text-ink active:bg-frame-hover">
            <AppIcon name="common/chevron-left" size={24} />
          </button>
          <div
            aria-hidden={!showTitle}
            className={cn(
              "min-w-0 flex-1 truncate text-center text-[17px] font-semibold text-ink transition-opacity duration-[var(--duration-fast)]",
              !showTitle && "opacity-0",
            )}
          >
            {title}
          </div>
          {/* The page's own actions, such as a note's menu, portal in here as they do into the desktop page bar. */}
          <div ref={actionsRef} className="flex min-w-11 shrink-0 items-center justify-end" />
        </header>
      )}
      <main
        className="phone-item min-h-0 flex-1 overflow-y-auto"
        onScrollCapture={largeTitle ? onScrollCapture : undefined}
      >
        <RouteErrorBoundary hash={hash} routeKey={resolved.key} onCatch={forgetRouteMemory}>
          {resolved.element}
        </RouteErrorBoundary>
      </main>
    </div>
  )
}
