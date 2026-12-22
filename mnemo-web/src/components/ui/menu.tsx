import type { ComponentProps, KeyboardEventHandler, ReactNode } from "react"
import { DropdownMenu } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { escapeHandler } from "@/lib/composing"
import { cn } from "@/lib/utils"

import { closeFocusHandler, type OpensDialog } from "./menu-focus"
import { CONTENT_CLASS, HINT_CLASS, ICON_CLASS, ITEM_CLASS, LABEL_CLASS, SEPARATOR_CLASS, itemClass } from "./menu-styles"

/** Not modal by default. Pass `modal` to override. */
export function Menu({ modal = false, ...props }: ComponentProps<typeof DropdownMenu.Root>) {
  return <DropdownMenu.Root modal={modal} {...props} />
}

export const MenuTrigger = DropdownMenu.Trigger
export const MenuSub = DropdownMenu.Sub

export function MenuContent({
  children,
  align = "start",
  side,
  className,
  opensDialog,
  container,
  onCloseAutoFocus,
  onKeyDown,
  onEscapeKeyDown,
}: {
  children: ReactNode
  align?: "start" | "center" | "end"
  side?: "top" | "right" | "bottom" | "left"
  className?: string
  /** Set when items open a dialog or an inline editor that needs the caret. */
  opensDialog?: OpensDialog
  container?: HTMLElement | null
  onCloseAutoFocus?: (event: Event) => void
  /** Submenus portal out but their keys still bubble here. */
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  /** Runs before Escape closes the menu, for a field inside it that drops its draft. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void
}) {
  return (
    <DropdownMenu.Portal container={container ?? undefined}>
      <DropdownMenu.Content
        align={align}
        side={side}
        sideOffset={4}
        collisionPadding={8}
        className={cn(CONTENT_CLASS, className)}
        onKeyDown={onKeyDown}
        onEscapeKeyDown={escapeHandler(onEscapeKeyDown)}
        onCloseAutoFocus={onCloseAutoFocus ?? closeFocusHandler(opensDialog)}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  )
}

export interface MenuItemProps {
  children: ReactNode
  onSelect?: () => void
  icon?: IconName
  leading?: ReactNode
  hint?: string
  danger?: boolean
  emphasis?: boolean
  disabled?: boolean
  description?: string
  keyShortcuts?: string
  tooltip?: string
}

export function MenuItem({ children, onSelect, icon, leading, hint, danger, emphasis, disabled, description, keyShortcuts, tooltip }: MenuItemProps) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      aria-keyshortcuts={keyShortcuts}
      data-tooltip={tooltip}
      data-tooltip-side={tooltip ? "left" : undefined}
      className={cn(itemClass(danger, emphasis), description && "items-start py-1.5")}
    >
      <MenuItemBody icon={icon} leading={leading} hint={hint} description={description}>
        {children}
      </MenuItemBody>
    </DropdownMenu.Item>
  )
}

export function MenuSubMenu({
  children,
  label,
  icon,
  hint,
  emphasis,
}: {
  children: ReactNode
  label: string
  icon?: IconName
  hint?: string
  emphasis?: boolean
}) {
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger
        className={cn(
          ITEM_CLASS,
          "text-ink-2 data-[highlighted]:bg-frame-hover data-[highlighted]:text-ink data-[state=open]:bg-frame-hover data-[state=open]:text-ink",
          emphasis && "font-medium text-ink",
        )}
      >
        <MenuItemBody icon={icon} hint={hint} trailing={<AppIcon name="common/chevron-right" size={12} className={ICON_CLASS} />}>
          {label}
        </MenuItemBody>
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent sideOffset={2} alignOffset={-4} onEscapeKeyDown={escapeHandler()} className={CONTENT_CLASS}>
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  )
}

export function MenuRadioGroup({
  value,
  onValueChange,
  children,
}: {
  value: string
  onValueChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <DropdownMenu.RadioGroup value={value} onValueChange={onValueChange}>
      {children}
    </DropdownMenu.RadioGroup>
  )
}

export function MenuRadioItem({
  value,
  icon,
  disabled,
  onSelect,
  children,
}: {
  value: string
  icon?: IconName
  disabled?: boolean
  onSelect?: () => void
  children: ReactNode
}) {
  const check = (
    <DropdownMenu.ItemIndicator className="flex">
      <AppIcon name="common/check" size={13} className="text-ink-2" />
    </DropdownMenu.ItemIndicator>
  )
  return (
    <DropdownMenu.RadioItem value={value} disabled={disabled} onSelect={onSelect} className={itemClass()}>
      {icon ? (
        <MenuItemBody icon={icon} trailing={<span className="grid size-[14px] shrink-0 place-items-center">{check}</span>}>
          {children}
        </MenuItemBody>
      ) : (
        <>
          <span className="grid size-[14px] shrink-0 place-items-center">{check}</span>
          <MenuItemBody>{children}</MenuItemBody>
        </>
      )}
    </DropdownMenu.RadioItem>
  )
}

export function MenuCheckItem({
  checked,
  onSelect,
  closeOnSelect = true,
  icon,
  leading,
  hint,
  description,
  disabled,
  children,
}: {
  checked: boolean
  onSelect?: () => void
  /** Set false on a row that is one tick among several. Radix closes the menu after every select. */
  closeOnSelect?: boolean
  icon?: IconName
  leading?: ReactNode
  hint?: string
  description?: string
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <DropdownMenu.CheckboxItem
      checked={checked}
      disabled={disabled}
      onSelect={(event) => {
        if (!closeOnSelect) event.preventDefault()
        onSelect?.()
      }}
      className={cn(itemClass(), description && "items-start")}
    >
      <MenuItemBody
        icon={icon}
        leading={leading}
        hint={hint}
        description={description}
        trailing={
          <span
            className={cn("grid size-[14px] shrink-0 place-items-center", description && "mt-[3px]")}
          >
            <DropdownMenu.ItemIndicator className="flex">
              <AppIcon name="common/check" size={13} className="text-ink-2" />
            </DropdownMenu.ItemIndicator>
          </span>
        }
      >
        {children}
      </MenuItemBody>
    </DropdownMenu.CheckboxItem>
  )
}

export function MenuItemBody({
  children,
  icon,
  leading,
  hint,
  description,
  trailing,
}: {
  children: ReactNode
  icon?: IconName
  leading?: ReactNode
  hint?: string
  description?: string
  trailing?: ReactNode
}) {
  return (
    <>
      {leading ?? (icon ? <AppIcon name={icon} size={15} className={cn(ICON_CLASS, description && "mt-[3px]")} /> : null)}
      {description ? (
        <span className="min-w-0 flex-1">
          <span className="block truncate">{children}</span>
          <span className="mt-0.5 block text-caption leading-snug text-ink-3">{description}</span>
        </span>
      ) : (
        <span className="flex-1 truncate">{children}</span>
      )}
      {hint ? <span className={cn(HINT_CLASS, description && "mt-[2px]")}>{hint}</span> : null}
      {trailing}
    </>
  )
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className={SEPARATOR_CLASS} />
}

export function MenuSectionLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu.Label className={LABEL_CLASS}>
      {children}
    </DropdownMenu.Label>
  )
}
