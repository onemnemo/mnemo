import type { ComponentProps, KeyboardEventHandler, ReactNode } from "react"
import { DropdownMenu } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { cn } from "@/lib/utils"

import { closeFocusHandler, type OpensDialog } from "./menu-focus"
import { CONTENT_CLASS, HINT_CLASS, ICON_CLASS, ITEM_CLASS, LABEL_CLASS, SEPARATOR_CLASS, itemClass } from "./menu-styles"

// The app's flyout menu, styled once. Mirrors the desktop MenuFlyout: an icon
// column, an optional right-aligned gesture hint, danger and section-header
// variants, and nested submenus.

/** Not modal, for the reasons ./context-menu states; pass `modal` to override. */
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
}: {
  children: ReactNode
  align?: "start" | "center" | "end"
  /** Which edge of the trigger the menu opens from. */
  side?: "top" | "right" | "bottom" | "left"
  className?: string
  /** Set on a menu whose items put a caret on screen, a dialog or an inline editor. */
  opensDialog?: OpensDialog
  /** Portals into this element instead of the body, for a menu that must stay inside an overlay above its tier. */
  container?: HTMLElement | null
  /** Replaces the default hand-back of focus to the trigger, for a menu that returns it elsewhere. */
  onCloseAutoFocus?: (event: Event) => void
  /** Keys typed in the menu, including its open submenus, which portal out but still bubble here. */
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
}) {
  return (
    <DropdownMenu.Portal container={container ?? undefined}>
      <DropdownMenu.Content
        align={align}
        side={side}
        sideOffset={4}
        className={cn(CONTENT_CLASS, className)}
        onKeyDown={onKeyDown}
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
  /** Takes the icon column when the row's mark is not a glyph. */
  leading?: ReactNode
  /** Right-aligned shortcut or count, as the desktop menus show. */
  hint?: string
  danger?: boolean
  /** Draws the item as the suggested action (the deck menu pre-highlights one). */
  emphasis?: boolean
  disabled?: boolean
  /** A muted second line under the label. */
  description?: string
  /** Announced to assistive tech as the key that runs this row. */
  keyShortcuts?: string
  /** A hover hint drawn by the tooltip host, beside the menu so it never covers a row. */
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

/** A submenu whose trigger row looks and reads like a normal item. */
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
        <DropdownMenu.SubContent sideOffset={2} alignOffset={-4} className={CONTENT_CLASS}>
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  )
}

/**
 * A group of mutually exclusive choices, e.g. a width. The check sits in the same
 * icon column a normal item's glyph uses, so a radio group and a plain list of
 * items keep one text baseline instead of stepping in and out.
 */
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

export function MenuRadioItem({ value, icon, children }: { value: string; icon?: IconName; children: ReactNode }) {
  const check = (
    <DropdownMenu.ItemIndicator className="flex">
      <AppIcon name="common/check" size={13} className="text-ink-2" />
    </DropdownMenu.ItemIndicator>
  )
  // With an icon the glyph takes the left column and the check moves to the right edge.
  return (
    <DropdownMenu.RadioItem value={value} className={itemClass()}>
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

/**
 * A row that reports a state as well as running a verb.
 *
 * The tick sits after the label, not before it. The column in front belongs to
 * the row's own glyph, which says what the row is *about*, and a colour swatch
 * that vanished the moment its colour was the chosen one would be hiding the
 * answer at the only moment it matters. Trailing also puts the tick in the same
 * place a submenu puts its chevron, so a menu mixing toggles, submenus and plain
 * verbs keeps one left edge and one right edge instead of four.
 */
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
  /**
   * False on a row that is one tick among several: Radix closes the menu after
   * every select, so switching two things on would otherwise cost two trips.
   */
  closeOnSelect?: boolean
  icon?: IconName
  /** Drawn in the icon column instead of a glyph, e.g. a colour swatch. */
  leading?: ReactNode
  hint?: string
  /** A second line under the label, for a state the label cannot spell out. */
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
        // The slot is reserved whether or not it is ticked, so a row does not
        // shift sideways as it is toggled.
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
  /** Takes the icon column when the row's mark is not a glyph. */
  leading?: ReactNode
  hint?: string
  /** A second line under the label. The row aligns to the top once it has one. */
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

/** A non-interactive grouping caption, e.g. "PRACTICE · NO SCHEDULE". */
export function MenuSectionLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu.Label className={LABEL_CLASS}>
      {children}
    </DropdownMenu.Label>
  )
}
