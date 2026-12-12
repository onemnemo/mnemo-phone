import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { Modal } from "@/components/ui/modal"
import { Switch } from "@/components/ui/switch"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { MODES, type Preferences } from "./navigation"

export function SidebarSettings({ settings, onChange, onClose }: {
  settings: Preferences
  onChange: (next: Preferences) => void
  onClose: () => void
}) {
  const t = useT()
  const sb = (key: string) => t("Sidebar", key)
  const { hidden, layout } = settings
  const modules = MODES.slice(1)

  return (
    <Modal open size="sm" onClose={onClose} title={sb("Customize")} closeLabel={t("Common", "Close")}>
      <div className="w-full overflow-y-auto px-5 pb-5">
        <div className="grid grid-cols-2 gap-3" role="group" aria-label={sb("ModesLabel")}>
          {(["dropdown", "list"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={layout === choice}
              onClick={() => onChange({ ...settings, layout: choice })}
              className={cn(
                "flex flex-col items-center gap-2 rounded-xl border p-3 text-[13px] font-medium",
                layout === choice ? "border-accent bg-accent-wash text-accent-ink" : "border-line text-ink-2 hover:bg-frame-hover",
                FOCUS_INSET,
              )}
            >
              <span aria-hidden className="flex h-20 w-full max-w-32 flex-col gap-1 rounded-lg border border-line bg-canvas p-2">
                {MODES.slice(0, 3).map(({ value, icon }, i) => (
                  <span key={value} className={cn("flex flex-1 items-center gap-2 rounded px-1", i === 0 && "bg-frame-active")}>
                    {i === 0 || choice === "list" ? <AppIcon name={icon} size={12} /> : null}
                    <span className={cn("h-1 rounded-full bg-current", i === 0 ? "w-10 opacity-60" : "w-14 opacity-20")} />
                    {i === 0 && choice === "dropdown" && <AppIcon name="chevron-down" className="ml-auto" size={12} />}
                  </span>
                ))}
              </span>
              {sb(choice === "dropdown" ? "Dropdown" : "List")}
            </button>
          ))}
        </div>
        <h3 className="mb-2 mt-5 text-[13px] font-medium text-ink-2">{sb("Modules")}</h3>
        <div className="divide-y divide-line-soft rounded-xl border border-line bg-canvas">
          {modules.map(({ value, icon, label }) => {
            const visible = !hidden.includes(value)
            return (
              <div key={value} className="flex items-center gap-3 px-3.5 py-3 text-[14px] text-ink">
                <AppIcon name={icon} size={18} className={visible ? "text-accent-ink" : "text-ink-3"} />
                <span className="flex-1">{sb(label)}</span>
                <Switch
                  checked={visible}
                  disabled={visible && hidden.length === modules.length - 1}
                  label={sb(label)}
                  onChange={(show) => onChange({
                    ...settings,
                    hidden: show ? hidden.filter((item) => item !== value) : [...hidden, value],
                  })}
                />
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-[12.5px] leading-5 text-ink-3">{sb("VisibilityHint")}</p>
      </div>
    </Modal>
  )
}
