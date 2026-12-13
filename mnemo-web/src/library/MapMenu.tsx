import { OpenInNewTabItem } from "@/components/shell/sidebar/OpenInNewTabItem"
import { useT } from "@/i18n/useT"
import { useMapFavourite } from "@/mindmap/api"
import { renderContextMenu } from "@/mindmap/library/components/LibraryMenu"
import { mapMenuItems } from "@/mindmap/library/menu-items"
import { useLibraryActions } from "@/mindmap/library/useLibraryActions"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { openMapInPeek } from "@/peek/store"

import { routeOfItem } from "./selection"
import type { LibraryItem } from "./types"

export function MapMenu({ item }: { item: LibraryItem }) {
  const t = useT()
  const actions = useLibraryActions()
  const openTransfer = useMindmapTransfer((state) => state.open)
  const star = useMapFavourite(item.id)
  const title = item.title || t("Mindmap", "UntitledMap")
  const entries = mapMenuItems({
    t,
    on: {
      favourite: { on: star.favourite, toggle: star.toggle },
      peek: () => openMapInPeek(item.id),
      rename: () => void actions.renameMap(item.id, item.title),
      duplicate: () => void actions.duplicateMap(item.id),
      export: () => openTransfer({ direction: "export", scope: { label: title, mapIds: [item.id] } }),
      remove: () => void actions.deleteMap(item.id),
    },
  })
  return (
    <>
      <OpenInNewTabItem route={routeOfItem("map", item.id).join("/")} />
      {renderContextMenu(entries)}
    </>
  )
}
