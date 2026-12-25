import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { useCreateLibraryFolder } from "@/library/api"
import { useFolderActions } from "@/library/folder-actions"
import { NewMenuContent } from "@/library/NewMenuItems"
import { openImport, openImportOf } from "@/library/transfer"
import { KIND_ORDER, MODE_KIND, primaryFirst } from "@/library/types"

import type { Mode } from "./navigation"

export function SidebarNewMenu({ mode, hidden, className }: { mode: Mode; hidden: readonly Mode[]; className: string }) {
  const t = useT()
  const actions = useFolderActions({ filter: "all", folders: [], items: [] })
  const createFolder = useCreateLibraryFolder()
  const shown = KIND_ORDER.filter((kind) => !hidden.some((value) => value !== "home" && MODE_KIND[value] === kind))
  const kinds = primaryFirst(shown, mode === "home" ? "note" : MODE_KIND[mode])
  const label = t("Library", "New")

  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" aria-label={label} title={label} className={className} style={{ transitionDuration: "var(--duration-fast)" }}>
          <AppIcon name="notes/compose" size={16} />
        </button>
      </MenuTrigger>
      <NewMenuContent
        align="end"
        kinds={kinds}
        create={(kind) => actions.create(kind, null)}
        newFolder={() => void createFolder.mutateAsync({ name: t("Library", "NewFolder"), parentId: null })}
        onImport={() => (mode === "home" ? openImport("home") : openImportOf(kinds[0] ?? "note"))}
      />
    </Menu>
  )
}
