import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { RowLabel } from "./RowLabel"

export function SettingRowShell({
  title,
  description,
  children,
  dimmed = false,
  align = "center",
}: {
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  dimmed?: boolean
  align?: "center" | "start"
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap justify-between gap-x-8 gap-y-2.5 py-[13px] phone:gap-x-4",
        align === "center" ? "items-center" : "items-start",
        dimmed && "opacity-60",
      )}
    >
      {/* A phone keeps the control on the label's row, as iOS settings do. */}
      <div className="min-w-[15rem] flex-1 phone:min-w-0">
        <RowLabel title={title} description={description} />
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  )
}
