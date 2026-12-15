import { cn } from "@/lib/utils"

import "./eyes.css"

/**
 * The two eyes from the logo, drawn at the logo's proportions. "Look" glances around and blinks,
 * as in the welcome animation. "Rest" only blinks now and then.
 */
export function Eyes({ mood = "look", size = 108, className }: { mood?: "look" | "rest"; size?: number; className?: string }) {
  // In the logo each eye is 14 wide and 27 tall with 11 between them.
  const width = (size * 14) / 27
  const gap = (size * 11) / 27
  return (
    <div aria-hidden className={cn("mnemo-eyes flex", mood === "look" && "mnemo-eyes-look", className)} style={{ gap }}>
      <i className="mnemo-eye rounded-full bg-ink" style={{ width, height: size }} />
      <i className="mnemo-eye rounded-full bg-ink" style={{ width, height: size }} />
    </div>
  )
}
