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
  /** When set, the type cannot change, and this says why. */
  typeLockedReason?: string
  className?: string
  /** Controls placed between the type menu and the close button. */
  children?: ReactNode
}

const QUIET = "h-8 gap-1.5 px-2 text-[13.5px] font-medium text-ink-2 hover:text-ink data-[state=open]:bg-frame-hover data-[state=open]:text-ink"

/** The title, the deck and card type menus and the close button every layout of the editor shares. */
export function FactEditorHeader(props: FactEditorHeaderProps) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const type = props.typeChoices.find((choice) => choice.value === props.typeId)
  const locked = props.typeLockedReason !== undefined

  return (
    <div className={cn("flex flex-none items-center gap-0.5 py-3 pr-3 pl-5", props.className)}>
      <Dialog.Title className="mr-1.5 text-[15px] font-[650] text-ink">{props.title}</Dialog.Title>

      <DeckPicker value={props.deckId} options={props.deckOptions} onChange={props.onDeck} triggerClass={QUIET} />

      <div className="flex-1" />

      <Menu>
        {/* The disabled trigger takes no pointer events, so the hint sits on a wrapper. */}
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

      {props.children}
      <Dialog.Close asChild>
        <IconButton icon="common/x" iconSize={16} label={t("Common", "Close")} />
      </Dialog.Close>
    </div>
  )
}
