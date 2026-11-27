import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { ModuleHomeHeader } from "@/components/module-home/ModuleHomeHeader"
import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { useMindmapTransfer } from "@/mindmap/transfer/store"

import { folderMeta } from "../folder-meta"
import type { FolderCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { LibraryMenuItems } from "./LibraryMenu"
import { useFolderMenuEntries } from "./useLibraryMenuEntries"

/** The page head for the root and for a folder. */
export function LibraryHeader({
  folder,
  mapCount,
  folderCount,
  dueCount,
  allMapIds,
  actions,
}: {
  /** Null at the root, where the header names the module instead of a folder. */
  folder: FolderCardModel | null
  mapCount: number
  folderCount: number
  dueCount: number
  /** Every map in the library, which is what the root's export offers. */
  allMapIds: readonly string[]
  actions: LibraryActions
}) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)
  const openTransfer = useMindmapTransfer((state) => state.open)

  const newMenu = (
    <>
      <MenuItem icon="common/sitemap" onSelect={actions.createMapHere}>
        {mm("NewMenuMap")}
      </MenuItem>
      <MenuItem icon="common/folder" onSelect={() => void actions.createFolderHere()}>
        {mm("NewMenuFolder")}
      </MenuItem>
    </>
  )

  if (!folder) {
    const totals = [
      tPlural(t, "Mindmap", { one: "MapsCountOne", many: "MapsCountMany" }, mapCount),
      tPlural(t, "Mindmap", { one: "FoldersCountOne", many: "FoldersCountMany" }, folderCount),
    ]
    return (
      <ModuleHomeHeader
        title={mm("Title")}
        menuLabel={mm("MoreActions")}
        menuItems={[
          { id: "import", label: mm("Import"), icon: "common/download", opensDialog: true, onSelect: () => openTransfer({ direction: "import", scope: null }) },
          {
            id: "export",
            label: mm("Export"),
            icon: "common/upload",
            opensDialog: true,
            onSelect: () =>
              openTransfer({
                direction: "export",
                scope: { label: mm("TransferScopeAllMindmaps"), mapIds: [...allMapIds] },
              }),
          },
          { id: "new-folder", label: t("Library", "NewFolder"), icon: "common/folder", onSelect: () => void actions.createFolderHere() },
        ]}
        menuFooter={totals}
        primary={{ label: mm("NewMindmapButton"), disabled: actions.busy, menu: newMenu }}
      />
    )
  }

  return (
    <header className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid size-[38px] shrink-0 place-items-center rounded-lg bg-canvas-sunken text-ink-icon">
          <AppIcon name="common/folder" size={19} />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] text-ink">{folder.folder.name}</h1>
          <p className="mt-0.5 truncate text-[13px] text-ink-2">{folderMeta(t, language, folder, dueCount)}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <FolderHeaderMenu folder={folder} actions={actions} />

        <Menu>
          <MenuTrigger asChild>
            <Button icon={<AppIcon name="notes/compose" size={14} strokeWidth={1.9} />} disabled={actions.busy}>
              {mm("NewMindmapButton")}
            </Button>
          </MenuTrigger>
          <MenuContent align="end" opensDialog>
            {newMenu}
          </MenuContent>
        </Menu>
      </div>
    </header>
  )
}

/** The open folder's verbs. Deleting the open folder walks out of it first. */
function FolderHeaderMenu({ folder, actions }: { folder: FolderCardModel; actions: LibraryActions }) {
  const t = useT()
  const label = t("Mindmap", "FolderActions")
  const entries = useFolderMenuEntries(folder, actions, true)

  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" aria-label={label} title={label} className="px-2">
          <AppIcon name="common/dots-vertical" size={16} />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <LibraryMenuItems entries={entries} />
      </MenuContent>
    </Menu>
  )
}
