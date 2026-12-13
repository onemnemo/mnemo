import { useRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { MenuContent, MenuItem, MenuSectionLabel, MenuSeparator, MenuSubMenu } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import { KIND_ICON, type LibraryKind } from "./types"

const ICON = "text-ink-3 group-data-[highlighted]/item:text-ink-2"
const CREATE_KEY: Record<LibraryKind, string> = { note: "NewPage", deck: "NewDeck", map: "NewMap" }
const KIND_KEY: Record<LibraryKind, string> = { note: "KindPages", deck: "KindDecks", map: "KindMaps" }

// The chosen action runs once the menu has closed. The focus return would otherwise close the prompt or the
// rename field that the action opens.
export function NewMenuContent({
  align,
  kinds,
  importKinds,
  inFolder,
  create,
  newFolder,
  importKind,
}: {
  align: "start" | "end"
  kinds: readonly LibraryKind[]
  importKinds: readonly LibraryKind[]
  inFolder?: string
  create: (kind: LibraryKind) => void
  newFolder: () => void
  importKind: (kind: LibraryKind) => void
}) {
  const t = useT()
  const pending = useRef<(() => void) | null>(null)
  const choose = (run: () => void) => () => {
    pending.current = run
  }
  const opensDialog = () => {
    const run = pending.current
    pending.current = null
    run?.()
    return run !== null
  }

  return (
    <MenuContent align={align} className="w-[240px]" opensDialog={opensDialog}>
      {inFolder !== undefined && <MenuSectionLabel>{t("Library", "InFolder", { 0: inFolder })}</MenuSectionLabel>}
      {kinds.map((kind) => (
        <MenuItem
          key={kind}
          emphasis
          leading={<AppIcon name={KIND_ICON[kind]} size={16} className={ICON} />}
          onSelect={choose(() => create(kind))}
        >
          {t("Library", CREATE_KEY[kind])}
        </MenuItem>
      ))}
      <MenuItem emphasis leading={<AppIcon name="folder" size={16} className={ICON} />} onSelect={choose(newFolder)}>
        {t("Library", "NewFolder")}
      </MenuItem>
      <MenuSeparator />
      {importKinds.length > 1 ? (
        <MenuSubMenu emphasis icon="sidebar/import" label={t("Sidebar", "Import")}>
          {importKinds.map((kind) => (
            <MenuItem key={kind} onSelect={choose(() => importKind(kind))}>
              {t("Library", KIND_KEY[kind])}
            </MenuItem>
          ))}
        </MenuSubMenu>
      ) : (
        <MenuItem
          emphasis
          leading={<AppIcon name="sidebar/import" size={16} className={ICON} />}
          onSelect={choose(() => importKind(importKinds[0] ?? "note"))}
        >
          {t("Sidebar", "Import")}
        </MenuItem>
      )}
    </MenuContent>
  )
}
