import { useState, type KeyboardEvent, type ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { cn } from "@/lib/utils"

import { Button, type ButtonSize } from "./button"
import { FOCUS_INSET } from "./interaction"
import { Menu, MenuContent, MenuTrigger } from "./menu"

interface BaseProps {
  label: string
  icon?: IconName
  /** Icon and chevron size in px. */
  iconSize?: number
  onClick: () => void
  disabled?: boolean
  loading?: boolean
  size?: ButtonSize
  /** Classes for the main segment, for a density the sizes do not cover. */
  className?: string
}

interface MenuProps {
  /** Menu items. */
  menu: ReactNode
  /** Accessible name of the chevron segment. */
  menuLabel: string
  /** Controlled open state, for a caller that closes the menu itself. */
  menuOpen?: boolean
  onMenuOpenChange?: (open: boolean) => void
  /** Unmounts the menu content, so a close animation does not play over the next screen. */
  menuHidden?: boolean
  menuClassName?: string
  onMenuKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void
}

/** Without a menu (or with `false`, from `cond && items`) no chevron is drawn and this is a plain button. */
export type SplitButtonProps = BaseProps & (MenuProps | { menu?: false | null; menuLabel?: undefined })

/**
 * A primary action joined to a chevron that opens a menu of related actions. Split rather than
 * a plain menu when one action is the common case and the rest are one more click. Solid only:
 * the seam is drawn against the filled colour.
 */
export function SplitButton(props: SplitButtonProps) {
  const { label, icon, iconSize = 14, onClick, disabled, loading, size = "md", className } = props
  const [innerOpen, setInnerOpen] = useState(false)
  const hasMenu = props.menu !== undefined && props.menu !== null && props.menu !== false

  // The ring is drawn inside each segment, since the flush neighbour would paint over an outside one.
  const main = (
    <Button
      size={size}
      disabled={disabled}
      loading={loading}
      onClick={onClick}
      icon={icon ? <AppIcon name={icon} size={iconSize} /> : undefined}
      className={cn(hasMenu && cn("rounded-r-none", FOCUS_INSET), className)}
    >
      {label}
    </Button>
  )

  if (!hasMenu) return main
  const { menu, menuLabel, menuOpen, onMenuOpenChange, menuHidden, menuClassName, onMenuKeyDown } = props as BaseProps & MenuProps
  const controlled = menuOpen !== undefined
  const open = controlled ? menuOpen : innerOpen

  return (
    <div className="flex items-stretch">
      {main}
      <span className="w-px bg-solid-fg/20" />
      <Menu
        open={open}
        onOpenChange={(next) => {
          if (!controlled) setInnerOpen(next)
          onMenuOpenChange?.(next)
        }}
      >
        <MenuTrigger asChild>
          <Button size={size} disabled={disabled} aria-label={menuLabel} className={cn("w-7 rounded-l-none px-0", FOCUS_INSET)}>
            <AppIcon name="common/chevron-down" size={iconSize} />
          </Button>
        </MenuTrigger>
        {menuHidden ? null : (
          <MenuContent align="end" className={menuClassName} onKeyDown={onMenuKeyDown}>
            {menu}
          </MenuContent>
        )}
      </Menu>
    </div>
  )
}
