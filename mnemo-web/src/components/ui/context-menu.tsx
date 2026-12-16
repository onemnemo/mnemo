import type { ComponentProps, ReactNode, Ref } from "react"
import { ContextMenu as RadixContextMenu } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"

import { cn } from "@/lib/utils"

import { MenuItemBody } from "./menu"
import { closeFocusHandler, type OpensDialog } from "./menu-focus"
import { CONTENT_CLASS, ICON_CLASS, ITEM_CLASS, LABEL_CLASS, SEPARATOR_CLASS, itemClass } from "./menu-styles"

// Not modal because a modal menu locks the whole document each time it opens.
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
  contentRef?: Ref<HTMLDivElement>
  children: ReactNode
  onCloseAutoFocus?: (event: Event) => void
  opensDialog?: OpensDialog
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

export function ContextMenuRadioGroup({
  value,
  onValueChange,
  children,
}: {
  value: string
  onValueChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <RadixContextMenu.RadioGroup value={value} onValueChange={onValueChange}>
      {children}
    </RadixContextMenu.RadioGroup>
  )
}

export function ContextMenuRadioItem({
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
  return (
    <RadixContextMenu.RadioItem value={value} disabled={disabled} onSelect={onSelect} className={itemClass()}>
      <MenuItemBody
        icon={icon}
        trailing={
          <span className="grid size-[14px] shrink-0 place-items-center">
            <RadixContextMenu.ItemIndicator className="flex">
              <AppIcon name="common/check" size={13} className="text-ink-2" />
            </RadixContextMenu.ItemIndicator>
          </span>
        }
      >
        {children}
      </MenuItemBody>
    </RadixContextMenu.RadioItem>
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

export function ContextMenuSectionLabel({ children }: { children: ReactNode }) {
  return (
    <RadixContextMenu.Label className={LABEL_CLASS}>
      {children}
    </RadixContextMenu.Label>
  )
}
