import type { ReactNode } from "react"

import type { DeckSummaryDto } from "@/api/types"
import { EmojiPickerButton } from "@/components/emoji/EmojiPickerButton"
import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { barIconButton } from "@/components/shell/pagebar/bar-button"
import { PageBarSlot } from "@/components/shell/pagebar/page-bar-slots"
import { Button } from "@/components/ui/button"
import { useUpdateDeck } from "@/flashcards/api"
import { Retention, retentionReading } from "@/flashcards/bits"
import { useCardEditor } from "@/flashcards/editor/store"
import { estimatedMinutes } from "@/flashcards/library/tree"
import { formatCount, pluralKey } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { formFactor } from "@/lib/form-factor"
import { formatRelative } from "@/lib/relative-date"
import { cn } from "@/lib/utils"

import { useAheadCounts } from "../useAheadCounts"
import { DeckMenu } from "./DeckMenu"
import { DueBuckets } from "./DueBuckets"
import { StudySplitButton } from "./StudySplitButton"

// Counts are clipped to the daily budget and can read lower than the filtered rows.
export function DeckHeader({ deck }: { deck: DeckSummaryDto }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const openAdd = useCardEditor((state) => state.openAdd)
  const updateDeck = useUpdateDeck()

  const { total: work } = deck.dueCounts
  const ahead = useAheadCounts(deck.id)
  const retention = retentionReading(deck.retentionPercent, deck.retentionSampleSize)

  // The update replaces every field. Unchanged fields are sent back.
  const setIcon = (icon: string | null) =>
    void updateDeck.mutateAsync({
      id: deck.id,
      name: deck.name,
      description: deck.description,
      tags: deck.tags,
      icon,
    })

  return (
    <header className="mt-2">
      <div className="flex items-start justify-between gap-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-3">
        <div className="min-w-0">
          <h1 className="flex min-w-0 items-center gap-2 text-[22px] font-semibold tracking-[-0.02em] text-ink">
            <EmojiPickerButton
              value={deck.icon}
              context={deck.name}
              onChange={setIcon}
              fallback="square-stack"
              label={deck.icon ? fc("ChangeDeckIcon") : fc("AddDeckIcon")}
              size={32}
              glyphSize={18}
              className="-ml-1"
            />
            <span className="truncate" title={deck.name}>
              {deck.name}
            </span>
          </h1>
        </div>

        {formFactor() === "phone" ? (
          <>
            {/* The phone header holds Add and the menu, and Study sits at the bottom where the thumb is. */}
            <PageBarSlot slot="actions">
              <button type="button" aria-label={fc("DeckAddCards")} onClick={() => openAdd(deck.id)} className={barIconButton()}>
                <AppIcon name="plus" size={20} />
              </button>
              <DeckMenu deck={deck} />
            </PageBarSlot>
            <div data-phone-bottom-bar className="fixed inset-x-0 bottom-0 z-10 border-t border-line-soft bg-canvas px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
              <StudySplitButton
                deckId={deck.id}
                dueCount={work}
                allCount={deck.activeCards}
                ahead3={ahead.ahead3}
                ahead7={ahead.ahead7}
              />
            </div>
          </>
        ) : (
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" icon={<AppIcon name="plus" size={14} strokeWidth={1.9} />} onClick={() => openAdd(deck.id)}>
            {fc("DeckAddCards")}
          </Button>
          <StudySplitButton
            deckId={deck.id}
            dueCount={work}
            allCount={deck.activeCards}
            ahead3={ahead.ahead3}
            ahead7={ahead.ahead7}
          />
          <DeckMenu deck={deck} />
        </div>
        )}
      </div>

      <div className="mt-2.5 ml-9 flex flex-wrap items-center gap-x-[18px] gap-y-1.5 text-[13px] text-ink-3 phone:ml-0">
        <Fact icon="layers">
          {fc(pluralKey({ one: "DeckCardCountOne", many: "DeckCardCountMany" }, deck.totalCards), { count: formatCount(deck.totalCards) })}
        </Fact>

        {work > 0 ? (
          <>
            <span className="flex flex-wrap items-center gap-x-3">
              <DueBuckets counts={deck.dueCounts} />
            </span>
            <Fact icon="clock">{fc("EstimatedMinutesFormat", { 0: estimatedMinutes(work) })}</Fact>
          </>
        ) : (
          <Fact icon="circle-check">{fc("DeckCaughtUp")}</Fact>
        )}

        {/* A small sample shows nothing. No reviews is not 0% remembered. */}
        {retention !== null ? <Retention percent={retention} variant="header" label={fc("DeckRetentionFormat", { 0: retention })} /> : null}

        <Fact icon="calendar-clock">
          {deck.lastStudied
            ? fc("DeckLastStudiedFormat", { 0: formatRelative(deck.lastStudied, Date.now(), t) })
            : fc("DeckNeverStudied")}
        </Fact>
      </div>
    </header>
  )
}

function Fact({ icon, className, children }: { icon: IconName; className?: string; children: ReactNode }) {
  return (
    <span className={cn("flex items-center gap-1.5", className)}>
      <AppIcon name={icon} size={14} className="shrink-0 text-ink-3" />
      {children}
    </span>
  )
}
