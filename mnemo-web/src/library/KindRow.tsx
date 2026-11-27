import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Row } from "@/library/tree/Row"
import type { TreeDragHandle } from "@/library/tree/geometry"
import type { RowPosition } from "@/library/tree/row-model"
import { MARK, keyOpensItem } from "@/library/tree/row-parts"
import type { TreeDrag } from "@/library/useLibraryDrag"
import { openDeckInPeek, openMapInPeek } from "@/peek/store"

import { DeckMenu } from "./DeckMenu"
import { MapMenu } from "./MapMenu"
import { routeOfItem } from "./selection"
import type { ItemRowModel } from "./tree-model"
import { KIND_ICON } from "./types"

/** A deck or a map in the tree. */
export function KindRow({
  row,
  treeKey,
  position,
  selected,
  drag,
}: {
  row: ItemRowModel
  treeKey: string
  position?: RowPosition
  selected: boolean
  drag: TreeDrag
}) {
  const { item } = row
  const kind = item.kind as "deck" | "map"
  const handle: TreeDragHandle = { key: treeKey, kind: "note", itemKind: kind, id: item.id, label: item.title }
  const open = (alt: boolean) => {
    if (alt) return kind === "map" ? openMapInPeek(item.id) : openDeckInPeek(item.id)
    const [route, id] = routeOfItem(kind, item.id)
    navigate(route, id)
  }

  return (
    <Row
      treeKey={treeKey}
      rowKind="note"
      id={item.id}
      depth={row.depth}
      position={position}
      folderId={item.folderId}
      itemKind={kind}
      selected={selected}
      drag={drag}
      handle={handle}
      editing={null}
      onActivate={(event) => open(event.altKey)}
      onKeyActivate={keyOpensItem(open)}
      leading={
        <span aria-hidden className={MARK}>
          <AppIcon name={KIND_ICON[kind]} size={16} />
        </span>
      }
      label={item.title}
      menu={kind === "deck" ? <DeckMenu item={item} /> : <MapMenu item={item} />}
    />
  )
}
