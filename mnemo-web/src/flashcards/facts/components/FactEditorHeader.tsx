import type { ReactNode } from "react"
import { Dialog } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSectionLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { Tooltip } from "@/components/ui/tooltip"
import type { DeckOption } from "@/flashcards/editor/deck-options"
import { useT } from "@/i18n/useT"
import { formFactor } from "@/lib/form-factor"
import { cn } from "@/lib/utils"

import { useCardTypeManager } from "../../cardtypes/store"
import { DeckPicker } from "./DeckPicker"

export interface TypeChoice {
  value: string
  label: string
  icon: IconName
}

export interface FactEditorHeaderProps {
  title: string
  deckId: string
  deckOptions: DeckOption[]
  onDeck: (deckId: string) => void
  typeId: string
  typeChoices: TypeChoice[]
  onType: (typeId: string) => void
  typeLockedReason?: string
  className?: string
  children?: ReactNode
  /** The save button, placed in the header on a phone where the footer sits under the keyboard. */
  action?: ReactNode
}

const QUIET = "h-8 gap-1.5 px-2 text-[13.5px] font-medium text-ink-2 hover:text-ink data-[state=open]:bg-frame-hover data-[state=open]:text-ink"

export function FactEditorHeader(props: FactEditorHeaderProps) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const type = props.typeChoices.find((choice) => choice.value === props.typeId)
  const locked = props.typeLockedReason !== undefined

  const typeMenu = (
    <Menu>
      {/* Disabled triggers take no pointer events. The hint sits on a wrapper. */}
      <Tooltip label={props.typeLockedReason ?? ""}>
        <span className="inline-flex">
          <MenuTrigger asChild disabled={locked}>
            <Button
              variant="ghost"
              className={cn(QUIET, locked && "text-ink-3 disabled:opacity-100")}
              aria-label={`${fc("CardTypeLabel")}: ${type?.label ?? ""}`}
              icon={type ? <AppIcon name={type.icon} size={15} className="text-ink-3" /> : undefined}
              trailing={<AppIcon name={locked ? "lock" : "chevron-down"} size={13} className={locked ? "text-ink-3" : "text-ink-4"} />}
            >
              {type?.label}
            </Button>
          </MenuTrigger>
        </span>
      </Tooltip>
      <MenuContent align="end" className="w-[240px]">
        <MenuSectionLabel>{fc("CardTypeLabel")}</MenuSectionLabel>
        <MenuRadioGroup value={props.typeId} onValueChange={props.onType}>
          {props.typeChoices.map((choice) => (
            <MenuRadioItem key={choice.value} value={choice.value} icon={choice.icon}>
              {choice.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem icon="settings-2" onSelect={() => useCardTypeManager.getState().show()}>
          {fc("CardTypesManage")}
        </MenuItem>
      </MenuContent>
    </Menu>
  )

  if (formFactor() === "phone") {
    return (
      // The desktop className sizes a one-row header, so the phone layout leaves it out.
      <div className="flex flex-none flex-col border-b border-line-soft">
        <div className="grid h-14 grid-cols-[minmax(64px,1fr)_minmax(0,auto)_minmax(64px,1fr)] items-center px-2">
          <Dialog.Close asChild>
            <button type="button" className="h-11 justify-self-start px-2 text-[17px] text-ink-2 active:text-ink">
              {t("Common", "Cancel")}
            </button>
          </Dialog.Close>
          <Dialog.Title className="truncate text-center text-[17px] font-semibold text-ink">{props.title}</Dialog.Title>
          <div className="justify-self-end">{props.action}</div>
        </div>
        <div className="flex items-center gap-1 px-3 pb-2">
          <DeckPicker value={props.deckId} options={props.deckOptions} onChange={props.onDeck} triggerClass={QUIET} />
          <div className="flex-1" />
          {typeMenu}
          {props.children}
        </div>
      </div>
    )
  }

  return (
    <div className={cn("flex flex-none items-center gap-0.5 py-3 pr-3 pl-5", props.className)}>
      <Dialog.Title className="mr-1.5 text-[15px] font-[650] text-ink">{props.title}</Dialog.Title>

      <DeckPicker value={props.deckId} options={props.deckOptions} onChange={props.onDeck} triggerClass={QUIET} />

      <div className="flex-1" />

      {typeMenu}

      {props.children}
      <Dialog.Close asChild>
        <IconButton icon="common/x" iconSize={16} label={t("Common", "Close")} />
      </Dialog.Close>
    </div>
  )
}
