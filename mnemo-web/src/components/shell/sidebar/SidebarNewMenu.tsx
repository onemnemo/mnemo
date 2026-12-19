import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { useCreateLibraryFolder } from "@/library/api"
import { useFolderActions } from "@/library/folder-actions"
import { NewMenuContent } from "@/library/NewMenuItems"
import { openImport, openImportOf } from "@/library/transfer"
import { primaryFirst, type LibraryKind } from "@/library/types"

import type { Mode } from "./navigation"

const KIND_OF_MODE: Record<Exclude<Mode, "home">, LibraryKind> = { notes: "note", decks: "deck", maps: "map" }
const ALL: readonly LibraryKind[] = ["note", "deck", "map"]

export function SidebarNewMenu({ mode, hidden, className }: { mode: Mode; hidden: readonly Mode[]; className: string }) {
  const t = useT()
  const actions = useFolderActions({ filter: "all", folders: [], items: [] })
  const createFolder = useCreateLibraryFolder()
  const shown = ALL.filter((kind) => !hidden.some((value) => value !== "home" && KIND_OF_MODE[value] === kind))
  const kinds = primaryFirst(shown, mode === "home" ? "note" : KIND_OF_MODE[mode])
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
        importKinds={kinds.slice(0, 1)}
        create={(kind) => actions.create(kind, null)}
        newFolder={() => void createFolder.mutateAsync({ name: t("Library", "NewFolder"), parentId: null })}
        importKind={(kind) => (mode === "home" ? openImport("home") : openImportOf(kind))}
      />
    </Menu>
  )
}
