import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"

export function PhoneRow({ mark, title, meta, badge, onOpen }: { mark: ReactNode; title: string; meta: string; badge?: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex h-[62px] w-full items-center gap-3.5 px-5 text-left transition-colors active:bg-frame-hover">
      <span className="flex w-[22px] shrink-0 justify-center text-ink-3">{mark}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] text-ink">{title}</span>
        {meta ? <small className="mt-px block truncate text-[13.5px] text-ink-3">{meta}</small> : null}
      </span>
      {badge ? <span className="shrink-0 rounded-full bg-frame-hover px-2.5 py-1 text-[13px] font-medium tabular-nums text-ink-2">{badge}</span> : null}
    </button>
  )
}

export function NoteGlyph({ emoji, empty, size = 19 }: { emoji: string | null; empty?: boolean; size?: number }) {
  if (emoji) return <span aria-hidden className="leading-none" style={{ fontSize: size - 1 }}>{emoji}</span>
  return <AppIcon name={empty ? "notes/page-empty" : "notes/page"} size={size} preserveColors={false} />
}
