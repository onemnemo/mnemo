import { useMemo } from "react"

import { navigate } from "@/app/router"

import { AppIcon } from "@/components/icon/AppIcon"
import { PageBarSlot } from "@/components/shell/pagebar/page-bar-slots"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { formatRelative } from "@/lib/relative-date"
import { useLibraryData } from "@/library/api"
import { usePublishTrail } from "@/nav/trail"
import { usePublishTitleEdit } from "@/nav/trail-title"

import { useMapFavourite, useMindmap } from "../api"
import { useLibraryView } from "../library/store"
import { barIconButton } from "@/components/shell/pagebar/bar-button"
import { keepCanvasFocus } from "../chrome/keep-canvas-focus"
import { FindPageBarField } from "../find/FindPageBarField"
import type { MindmapFind } from "../find/useMindmapFind"
import { ExportMenu, type ExportMenuProps } from "../chrome/ExportMenu"
import { MapStyleMenu, type MapStyleMenuProps } from "../chrome/MapStyleMenu"
import { edgeKind, elementKind } from "../model/document"
import { MapMenu } from "./MapMenu"
import { mapTrailCrumbs } from "./trail"

export interface MapPageBarProps {
  mapId: string
  title: string | undefined
  modifiedAt: string | undefined
  editor: {
    canUndo: boolean
    canRedo: boolean
    undo: () => void
    redo: () => void
    undoLabel?: string | null
    redoLabel?: string | null
  }
  rename: {
    renaming: boolean
    start: () => void
    commit: (value: string, refocus: boolean) => void
    cancel: (refocus: boolean) => void
  }
  styleMenu: MapStyleMenuProps
  exportMenu: ExportMenuProps
  find: MindmapFind
}

function openLibraryAt(folderId: string | null) {
  useLibraryView.getState().openFolder(folderId)
  navigate("mindmap")
}

export function MapPageBar({
  mapId,
  title,
  modifiedAt,
  editor,
  rename,
  styleMenu,
  exportMenu,
  find,
}: MapPageBarProps) {
  const finding = find.open
  const t = useT()
  const mm = (key: string) => t("Mindmap", key)
  const { folders, items } = useLibraryData()
  const star = useMapFavourite(mapId)
  const doc = useMindmap(mapId || null).data
  const nodeCount = useMemo(() => (doc?.elements ?? []).filter((element) => elementKind(element) === "node").length, [doc])
  const linkCount = useMemo(() => (doc?.edges ?? []).filter((edge) => edgeKind(edge) === "link").length, [doc])

  const crumbs = useMemo(
    () =>
      mapTrailCrumbs({
        mapId,
        title,
        folders,
        items,
        rootLabel: t("Mindmap", "Title"),
        untitled: t("Mindmap", "UntitledMap"),
        openFolder: openLibraryAt,
      }),
    [mapId, title, folders, items, t],
  )
  usePublishTrail(crumbs)
  usePublishTitleEdit({
    editing: rename.renaming,
    label: mm("RenameMap"),
    onStart: rename.start,
    onCommit: rename.commit,
    onCancel: rename.cancel,
  })

  return (
    <>
      <PageBarSlot slot="meta">
        {modifiedAt ? (
          <span className="whitespace-nowrap text-[12.5px] tabular-nums text-ink-3">
            {t("Notes", "EditedFormat", { 0: formatRelative(modifiedAt, Date.now(), t) })}
          </span>
        ) : null}
      </PageBarSlot>
      <PageBarSlot slot="actions">
        {finding ? (
          <FindPageBarField find={find} />
        ) : (
          <>
            <button
              type="button"
              {...keepCanvasFocus}
              disabled={!editor.canUndo}
              onClick={editor.undo}
              title={editor.undoLabel ?? mm("UndoTooltip")}
              aria-label={mm("Undo")}
              className={barIconButton()}
            >
              <AppIcon name="common/undo" size={16} />
            </button>
            <button
              type="button"
              {...keepCanvasFocus}
              disabled={!editor.canRedo}
              onClick={editor.redo}
              title={editor.redoLabel ?? mm("RedoTooltip")}
              aria-label={mm("Redo")}
              className={barIconButton("mr-2.5")}
            >
              <AppIcon name="common/undo" size={16} className="-scale-x-100" />
            </button>
            <MapStyleMenu {...styleMenu} />
            <ExportMenu {...exportMenu} />
          </>
        )}
        <button
          type="button"
          {...keepCanvasFocus}
          aria-label={t("Notes", "Favourite")}
          title={star.favourite ? t("Notes", "Unfavourite") : t("Notes", "Favourite")}
          aria-pressed={star.favourite}
          onClick={star.toggle}
          className={barIconButton(star.favourite ? "text-tone-amber hover:text-tone-amber" : undefined)}
        >
          <AppIcon name={star.favourite ? "common/star-filled" : "common/star"} size={16} />
        </button>
        <MapMenu
          mapId={mapId}
          modifiedAt={modifiedAt}
          nodes={tPlural(t, "Mindmap", "NodeCount", nodeCount)}
          links={tPlural(t, "Mindmap", "LinkCount", linkCount)}
          onRename={rename.start}
          onFind={find.show}
        />
      </PageBarSlot>
    </>
  )
}
