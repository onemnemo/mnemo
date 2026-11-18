import type { ComponentProps, ReactNode, Ref } from "react"
import { ContextMenu as RadixContextMenu } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"

import { cn } from "@/lib/utils"

import { MenuItemBody } from "./menu"
import { closeFocusHandler, type OpensDialog } from "./menu-focus"
import { CONTENT_CLASS, ICON_CLASS, ITEM_CLASS, LABEL_CLASS, SEPARATOR_CLASS, itemClass } from "./menu-styles"

// The right-click twin of ./menu. Shares its styling so a context menu and a
// flyout are indistinguishable, which is what the desktop does - the card row's
// actions live on right-click there, with no per-row button.

/**
 * Not modal, unlike radix's default.
 *
 * A modal menu locks the page while it is open, and the lock is three document-wide
 * operations on every open: `pointer-events: none` on the body, which is inherited and so
 * invalidates style for every element under it, a scroll lock that rewrites the body's own
 * box, and an aria-hidden walk over everything the menu is not. The cost of all three grows
 * with the document, and the document here is a note. A menu is not a dialog: it dismisses
 * on the first press outside and manages its own focus, so it needs none of that, and real
 * dialogs have `./modal` for it. Pass `modal` to override.
 */
export function ContextMenu({ modal = false, ...props }: ComponentProps<typeof RadixContextMenu.Root>) {
  return <RadixContextMenu.Root modal={modal} {...props} />
}

export const ContextMenuTrigger = RadixContextMenu.Trigger

export function ContextMenuContent({
  children,
  opensDialog,
  onCloseAutoFocus,
  contentRef,
  className,
}: {
  /** The menu's own element, for a caller that has to move focus inside it. */
  contentRef?: Ref<HTMLDivElement>
  children: ReactNode
  /** Runs as the menu closes and may take focus itself with `preventDefault`. */
  onCloseAutoFocus?: (event: Event) => void
  /** Set on a menu whose items put a caret on screen, a dialog or an inline editor. */
  opensDialog?: OpensDialog
  /** A tier class for a menu opened inside a dialog, see ./modal-menu. */
  className?: string
}) {
  return (
    <RadixContextMenu.Portal>
      <RadixContextMenu.Content ref={contentRef} className={cn(CONTENT_CLASS, className)} onCloseAutoFocus={onCloseAutoFocus ?? closeFocusHandler(opensDialog)}>
        {children}
      </RadixContextMenu.Content>
    </RadixContextMenu.Portal>
  )
}

export function ContextMenuItem({
  children,
  onSelect,
  icon,
  hint,
  danger,
  emphasis,
  disabled,
}: {
  children: ReactNode
  onSelect?: () => void
  icon?: IconName
  hint?: string
  danger?: boolean
  /** Draws the item as the suggested action (the deck menu pre-highlights one). */
  emphasis?: boolean
  disabled?: boolean
}) {
  return (
    <RadixContextMenu.Item disabled={disabled} onSelect={onSelect} className={itemClass(danger, emphasis)}>
      <MenuItemBody icon={icon} hint={hint}>
        {children}
      </MenuItemBody>
    </RadixContextMenu.Item>
  )
}

/**
 * The right-click twin of `MenuCheckItem`, tick in the same trailing slot for the same reason: a
 * menu mixing toggles, submenus and plain verbs keeps one left edge and one right edge.
 */
export function ContextMenuCheckItem({
  checked,
  onSelect,
  icon,
  hint,
  disabled,
  children,
}: {
  checked: boolean
  onSelect?: () => void
  icon?: IconName
  hint?: string
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <RadixContextMenu.CheckboxItem
      checked={checked}
      disabled={disabled}
      onSelect={onSelect}
      className={itemClass()}
    >
      <MenuItemBody
        icon={icon}
        hint={hint}
        // The slot is reserved whether or not it is ticked, so a row does not
        // shift sideways as it is toggled.
        trailing={
          <span className="grid size-[14px] shrink-0 place-items-center">
            <RadixContextMenu.ItemIndicator>
              <AppIcon name="common/check" size={13} className="text-ink-2" />
            </RadixContextMenu.ItemIndicator>
          </span>
        }
      >
        {children}
      </MenuItemBody>
    </RadixContextMenu.CheckboxItem>
  )
}

export function ContextMenuSubMenu({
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
    <RadixContextMenu.Sub>
      <RadixContextMenu.SubTrigger
        className={cn(
          ITEM_CLASS,
          "text-ink-2 data-[highlighted]:bg-frame-hover data-[highlighted]:text-ink data-[state=open]:bg-frame-hover data-[state=open]:text-ink",
          emphasis && "font-medium text-ink",
        )}
      >
        <MenuItemBody icon={icon} hint={hint} trailing={<AppIcon name="common/chevron-right" size={12} className={ICON_CLASS} />}>
          {label}
        </MenuItemBody>
      </RadixContextMenu.SubTrigger>
      <RadixContextMenu.Portal>
        <RadixContextMenu.SubContent sideOffset={2} alignOffset={-4} className={CONTENT_CLASS}>
          {children}
        </RadixContextMenu.SubContent>
      </RadixContextMenu.Portal>
    </RadixContextMenu.Sub>
  )
}

export function ContextMenuSeparator() {
  return <RadixContextMenu.Separator className={SEPARATOR_CLASS} />
}

/** A non-interactive grouping caption, e.g. "PRACTICE / NO SCHEDULE". */
export function ContextMenuSectionLabel({ children }: { children: ReactNode }) {
  return (
    <RadixContextMenu.Label className={LABEL_CLASS}>
      {children}
    </RadixContextMenu.Label>
  )
}
