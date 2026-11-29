import { useRef, type ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Button } from "@/components/ui/button"
import type { OpensDialog } from "@/components/ui/menu-focus"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"

export interface ModuleHomeMenuItem {
  id: string
  label: string
  icon?: IconName
  disabled?: boolean
  /** Set when the item opens a dialog or field that takes the caret itself. */
  opensDialog?: boolean
  onSelect: () => void
}

export interface ModuleHomePrimary {
  label: string
  disabled?: boolean
  onSelect?: () => void
  menu?: ReactNode
  menuOpensDialog?: OpensDialog
}

export function ModuleHomeHeader({
  title,
  secondary,
  menuLabel,
  menuItems = [],
  menuFooter,
  primary,
}: {
  title: string
  secondary?: ReactNode
  menuLabel: string
  menuItems?: readonly ModuleHomeMenuItem[]
  menuFooter?: readonly string[] | null
  primary: ModuleHomePrimary
}) {
  const chosenOpensDialog = useRef(false)
  const moreOpensDialog = () => {
    const opens = chosenOpensDialog.current
    chosenOpensDialog.current = false
    return opens
  }
  const hasMenu = menuItems.length > 0 || Boolean(menuFooter?.length)
  const newButton = (
    <Button
      icon={<AppIcon name="notes/compose" size={14} strokeWidth={1.9} />}
      disabled={primary.disabled}
      onClick={primary.menu ? undefined : primary.onSelect}
    >
      {primary.label}
    </Button>
  )

  return (
    <header className="flex min-w-0 items-center justify-between gap-4">
      <h1 className="min-w-0 truncate text-[22px] font-semibold tracking-[-0.02em] text-ink">{title}</h1>

      <div className="flex shrink-0 items-center gap-2">
        {secondary}

        {primary.menu ? (
          <Menu>
            <MenuTrigger asChild>{newButton}</MenuTrigger>
            <MenuContent align="end" opensDialog={primary.menuOpensDialog}>
              {primary.menu}
            </MenuContent>
          </Menu>
        ) : (
          newButton
        )}

        {hasMenu ? (
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" aria-label={menuLabel} title={menuLabel} className="px-2">
                <AppIcon name="common/dots-vertical" size={16} />
              </Button>
            </MenuTrigger>
            <MenuContent align="end" opensDialog={moreOpensDialog}>
              {menuItems.map((item) => (
                <MenuItem
                  key={item.id}
                  icon={item.icon}
                  disabled={item.disabled}
                  onSelect={() => {
                    chosenOpensDialog.current = Boolean(item.opensDialog)
                    item.onSelect()
                  }}
                >
                  {item.label}
                </MenuItem>
              ))}
              {menuFooter?.length ? (
                <>
                  {menuItems.length > 0 ? <MenuSeparator /> : null}
                  <div data-menu-footer className="px-2 pb-1.5 pt-1 text-[12px] text-ink-3">
                    {menuFooter.map((line, index) => (
                      <p key={index}>{line}</p>
                    ))}
                  </div>
                </>
              ) : null}
            </MenuContent>
          </Menu>
        ) : null}
      </div>
    </header>
  )
}
