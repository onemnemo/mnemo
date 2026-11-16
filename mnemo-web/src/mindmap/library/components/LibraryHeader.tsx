import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import { useMindmapTransfer } from "../../transfer/store"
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

  const countLine = folder
    ? folderMeta(t, language, folder, dueCount)
    : mm("RootCountFormat", { 0: mapCount, 1: folderCount })

  return (
    <header className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        {folder ? (
          <div className="grid size-[38px] shrink-0 place-items-center rounded-lg bg-canvas-sunken text-ink-icon">
            <AppIcon name="common/folder" size={19} />
          </div>
        ) : null}
        <div className="min-w-0">
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] text-ink">
            {folder ? folder.folder.name : mm("Title")}
          </h1>
          <p className="mt-0.5 truncate text-[13px] text-ink-2">{countLine}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {folder ? (
          <FolderHeaderMenu folder={folder} actions={actions} />
        ) : (
          // Root only, since an import restores folders.
          <Button
            variant="ghost"
            icon={<AppIcon name="common/download" size={14} />}
            onClick={() =>
              openTransfer({
                direction: "both",
                scope: { label: mm("TransferScopeAllMindmaps"), mapIds: [...allMapIds] },
              })
            }
          >
            {mm("Transfer")}
          </Button>
        )}

        <Menu>
          <MenuTrigger asChild>
            <Button variant="outline" icon={<AppIcon name="plus" size={14} strokeWidth={1.9} />} disabled={actions.busy}>
              {mm("New")}
            </Button>
          </MenuTrigger>
          <MenuContent align="end" opensDialog>
            <MenuItem icon="common/sitemap" onSelect={actions.createMapHere}>
              {mm("NewMenuMap")}
            </MenuItem>
            <MenuItem icon="common/folder" onSelect={() => void actions.createFolderHere()}>
              {mm("NewMenuFolder")}
            </MenuItem>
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
        <Button variant="outline" aria-label={label} title={label} className="px-2">
          <AppIcon name="common/dots-vertical" size={16} />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <LibraryMenuItems entries={entries} />
      </MenuContent>
    </Menu>
  )
}
