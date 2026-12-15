import type { ReactNode } from "react"

export function SectionLabel({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={id} className="mb-0.5 mt-2.5 flex h-5 items-center px-2.5 text-[12px] font-medium text-ink-3 first:mt-1.5 phone:mt-4 phone:h-6 phone:text-[13px]">{children}</div>
  )
}
