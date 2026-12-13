import { useT } from "@/i18n/useT"
import { useMapFavourite } from "@/mindmap/api"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { openMapInPeek } from "@/peek/store"

import { folderMenuItems, mapMenuItems, type LibraryMenuEntry } from "../menu-items"
import type { FolderCardModel, MapCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"

export function useMapMenuEntries(map: MapCardModel, actions: LibraryActions): readonly LibraryMenuEntry[] {
  const t = useT()
  const openTransfer = useMindmapTransfer((state) => state.open)
  const star = useMapFavourite(map.id)
  const title = map.title || t("Mindmap", "UntitledMap")

  return mapMenuItems({
    t,
    on: {
      favourite: { on: star.favourite, toggle: star.toggle },
      peek: () => openMapInPeek(map.id),
      rename: () => void actions.renameMap(map.id, map.title),
      duplicate: () => void actions.duplicateMap(map.id),
      export: () => openTransfer({ direction: "export", scope: { label: title, mapIds: [map.id] } }),
      remove: () => void actions.deleteMap(map.id),
    },
  })
}

export function useFolderMenuEntries(
  folder: FolderCardModel,
  actions: LibraryActions,
  leaving = false,
): readonly LibraryMenuEntry[] {
  const t = useT()

  return folderMenuItems({
    t,
    mapCount: folder.mapCount,
    on: {
      rename: () => void actions.renameFolder(folder.folder),
      import: () => actions.importIntoFolder(folder.folder),
      export: () => actions.exportFolder(folder.folder),
      remove: () => void actions.deleteFolder(folder.folder, leaving),
    },
  })
}
