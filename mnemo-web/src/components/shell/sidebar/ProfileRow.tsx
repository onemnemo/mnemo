import { useRef, useState } from "react"

import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { formatChordParts } from "@/keybinds/chord"
import { useShortcutChord } from "@/keybinds/store"
import { cn } from "@/lib/utils"
import { openImport } from "@/library/transfer"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"
import { openSettings } from "@/settings/dialog-store"

import type { Mode } from "./navigation"

const ICON = "text-ink-3 group-data-[highlighted]/item:text-ink-2"

export function ProfileRow({ mode }: { mode: Mode }) {
  const t = useT()
  const label = t("Topbar", "ProfileTooltip")
  const profile = useProfileIdentity()
  const chord = useShortcutChord("global.settings")
  const [open, setOpen] = useState(false)
  // Focus returns to the row only when the menu closes without a choice.
  const chosen = useRef(false)
  const choose = (run: () => void) => () => {
    chosen.current = true
    run()
  }

  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        if (next) chosen.current = false
        setOpen(next)
      }}
    >
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={profile.name ? `${profile.name}, ${label}` : label}
          className={cn(
            "flex h-[38px] w-full items-center gap-2.5 rounded-md px-2 text-left transition-colors duration-[var(--duration-fast)]",
            "hover:bg-frame-hover data-[state=open]:bg-frame-hover",
            FOCUS_INSET,
          )}
        >
          <ProfileMark name={profile.name} colour={profile.colour} pictureUrl={profile.pictureUrl} size={22} />
          <b className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{profile.name || label}</b>
          <AppIcon name="common/chevrons-up-down" size={14} className="text-ink-3" />
        </button>
      </MenuTrigger>
      <MenuContent side="top" className="w-[var(--radix-dropdown-menu-trigger-width)]" opensDialog={() => chosen.current}>
        <MenuItem
          emphasis
          leading={<AppIcon name="sidebar/trash" size={16} className={ICON} />}
          onSelect={choose(() => navigate("trash"))}
        >
          {t("Sidebar", "Trash")}
        </MenuItem>
        <MenuItem emphasis leading={<AppIcon name="sidebar/import" size={16} className={ICON} />} onSelect={choose(() => openImport(mode))}>
          {t("Sidebar", "Import")}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          emphasis
          leading={<AppIcon name="sidebar/settings" size={16} className={ICON} />}
          hint={chord ? formatChordParts(chord).join(" ") : undefined}
          onSelect={choose(openSettings)}
        >
          {t("Sidebar", "Settings")}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
