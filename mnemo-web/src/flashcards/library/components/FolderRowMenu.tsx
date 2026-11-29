import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import type { FolderMenuEntry } from "./folder-row-menu-items"

function renderFolderMenu(entries: readonly FolderMenuEntry[]) {
  return entries.map((entry) => {
    switch (entry.kind) {
      case "separator":
        return <MenuSeparator key={entry.id} />
      case "item":
        return (
          <MenuItem
            key={entry.id}
            icon={entry.icon}
            emphasis={entry.emphasis}
            danger={entry.danger}
            disabled={entry.disabled}
            onSelect={entry.run}
          >
            {entry.label}
          </MenuItem>
        )
    }
  })
}

export function FolderRowMenu({
  entries,
  opensEditor,
}: {
  entries: readonly FolderMenuEntry[]
  opensEditor: () => boolean
}) {
  const t = useT()
  const label = t("Flashcards", "FolderActions")

  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          // aria-expanded keeps the row visible while the flyout is open. Hover and focus-within no longer match it.
          className="grid size-7 place-items-center rounded-md text-ink-3 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 hover:bg-frame-active hover:text-ink"
        >
          <AppIcon name="common/ellipsis" size={15} />
        </button>
      </MenuTrigger>

      <MenuContent align="end" opensDialog={opensEditor}>
        {renderFolderMenu(entries)}
      </MenuContent>
    </Menu>
  )
}
