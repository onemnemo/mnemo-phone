import type { MouseEvent, ReactNode } from "react"

import { formFactor } from "@/lib/form-factor"
import { cn } from "@/lib/utils"

import { isCardActionClick } from "./card-click"
import { Swap } from "./Swap"

const TAP_IGNORES = "a, input, textarea, select, label, summary, audio, video, [role=button], [contenteditable='true']"

export function StudyFrame({
  occlusion,
  revealed,
  card,
  bar,
  hints,
  onReveal,
}: {
  occlusion: boolean
  revealed: boolean
  card: ReactNode
  bar: readonly [before: ReactNode, after: ReactNode]
  hints: readonly [before: ReactNode, after: ReactNode]
  onReveal?: () => void
}) {
  // On a phone a tap anywhere around the card shows the answer, as the space key does on a desktop.
  const tapToReveal = formFactor() === "phone" && !revealed && !occlusion && onReveal
  const onClick = tapToReveal
    ? (event: MouseEvent<HTMLDivElement>) => {
        if (isCardActionClick(event) || window.getSelection()?.toString()) return
        if ((event.target as Element).closest(TAP_IGNORES)) return
        onReveal()
      }
    : undefined
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center px-6">
      <div
        data-card-column
        className={cn(
          "scroll-thin flex min-h-0 w-full max-w-[720px] flex-1 flex-col overflow-y-auto",
          occlusion ? "justify-start pt-6 pb-3" : "pb-6",
        )}
        onClick={onClick}
      >
        {card}
      </div>
      <div className="flex w-full max-w-[720px] shrink-0 flex-col gap-3 pb-8">
        <Swap second={revealed} className="h-11 phone:h-14" first={bar[0]} next={bar[1]} />
        <Swap second={revealed} className="min-h-5" first={hints[0]} next={hints[1]} />
      </div>
    </div>
  )
}
