import { useMemo } from "react"

import { navigate } from "@/app/router"
import { tabs } from "@/app/tabs/store"
import { AppIcon } from "@/components/icon/AppIcon"
import { PageBarSlot } from "@/components/shell/pagebar/page-bar-slots"
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubMenu,
  MenuTrigger,
} from "@/components/ui/menu"
import { formatCount, pluralKey } from "@/i18n/plural"
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { useShortcutLabel } from "@/keybinds/store"
import { formatRelative } from "@/lib/relative-date"
import { useApplyLibraryMove, useLibraryData } from "@/library/api"
import { usePublishTrail } from "@/nav/trail"
import { usePublishTitleEdit } from "@/nav/trail-title"
import { describeError } from "@/api/error-copy"
import { toast } from "@/stores/toast"
import { useUndoDelete } from "@/trash/undo"

import { useDeleteMindmap, useDuplicateMindmap } from "../api"
import { barIconButton, keepCanvasFocus } from "../chrome/bar-button"
import { FindPageBarField } from "../find/FindPageBarField"
import type { MindmapFind } from "../find/useMindmapFind"
import { ExportMenu, type ExportMenuProps } from "../chrome/ExportMenu"
import { MapStyleMenu, type MapStyleMenuProps } from "../chrome/MapStyleMenu"
import { returnFocusToMap } from "./route-guards"
import { folderLabels, mapTrailCrumbs } from "./trail"

const NODES = { one: "NodeCountOne", many: "NodeCountMany" }
const LINKS = { one: "LinkCountOne", many: "LinkCountMany" }

export interface MapPageBarProps {
  mapId: string
  title: string | undefined
  modifiedAt: string | undefined
  nodeCount: number
  linkCount: number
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
  onFind: () => void
  find: MindmapFind
}

/** The map's chrome in the page bar, the way a note draws its own. */
export function MapPageBar({
  mapId,
  title,
  modifiedAt,
  nodeCount,
  linkCount,
  editor,
  rename,
  styleMenu,
  exportMenu,
  onFind,
  find,
}: MapPageBarProps) {
  const finding = find.open
  const t = useT()
  const mm = (key: string) => t("Mindmap", key)
  const { folders, items } = useLibraryData()

  const crumbs = useMemo(
    () =>
      mapTrailCrumbs({
        mapId,
        title,
        folders,
        items,
        rootLabel: t("Mindmap", "Title"),
        untitled: t("Mindmap", "UntitledMap"),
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
          <span className="whitespace-nowrap text-[13px] tabular-nums text-ink-3">
            {t("Notes", "EditedFormat", { 0: formatRelative(modifiedAt, Date.now(), t) })}
          </span>
        ) : null}
      </PageBarSlot>
      <PageBarSlot slot="actions">
        {finding ? (
          <FindPageBarField find={find} />
        ) : (
          <>
            <Hairline />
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
              className={barIconButton()}
            >
              {/* Redo is undo the other way round, so one drawing serves both. */}
              <AppIcon name="common/undo" size={16} className="-scale-x-100" />
            </button>
            <Hairline />
            <MapStyleMenu {...styleMenu} />
            <ExportMenu {...exportMenu} />
          </>
        )}
        <Hairline />
        <MapMenu
          mapId={mapId}
          modifiedAt={modifiedAt}
          nodes={t("Mindmap", pluralKey(NODES, nodeCount), { count: formatCount(nodeCount) })}
          links={t("Mindmap", pluralKey(LINKS, linkCount), { count: formatCount(linkCount) })}
          onRename={rename.start}
          onFind={onFind}
        />
      </PageBarSlot>
    </>
  )
}

function Hairline() {
  return <i aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
}

function MapMenu({
  mapId,
  modifiedAt,
  nodes,
  links,
  onRename,
  onFind,
}: {
  mapId: string
  modifiedAt: string | undefined
  nodes: string
  links: string
  onRename: () => void
  onFind: () => void
}) {
  const t = useT()
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)
  const language = useI18nStore((state) => state.language)
  const renameChord = useShortcutLabel("mindmap.edit-edge-label")
  const findChord = useShortcutLabel("mindmap.find")
  const { folders, items } = useLibraryData()
  const move = useApplyLibraryMove()
  const duplicate = useDuplicateMindmap({ silentError: true })
  const remove = useDeleteMindmap()
  const undo = useUndoDelete()

  const here = items.find((item) => item.kind === "map" && item.id === mapId)?.folderId ?? null
  const sorted = useMemo(() => [...folders].sort((a, b) => a.name.localeCompare(b.name)), [folders])
  const labels = useMemo(() => folderLabels(folders), [folders])
  const edited = useMemo(() => {
    if (!modifiedAt) return null
    const format = new Intl.DateTimeFormat(intlLocale(language), { dateStyle: "medium", timeStyle: "short" })
    return format.format(new Date(modifiedAt))
  }, [language, modifiedAt])

  const moveTo = async (target: string | null) => {
    if (target === here) return
    try {
      await move.mutateAsync({ folderWrites: [], itemMoves: [{ kind: "map", id: mapId, folderId: target, order: 0 }] })
    } catch {
      toast.warning(t("Library", "MoveErrorTitle"), { description: t("Library", "MoveErrorMessage") })
    }
  }

  const copy = async () => {
    try {
      const made = await duplicate.mutateAsync({ id: mapId })
      navigate("mindmap", made.id)
    } catch (error) {
      toast.warning(mm("ErrorTitle"), { description: describeError(t, error) })
    }
  }

  const trash = async () => {
    // Out of the map before the request, so the page never shows itself going missing.
    tabs.forgetRoute(`mindmap/${mapId}`)
    try {
      undo(await remove.mutateAsync(mapId))
    } catch {
      navigate("mindmap", mapId)
    }
  }

  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          {...keepCanvasFocus}
          title={mm("MapActions")}
          aria-label={mm("MapActions")}
          className={barIconButton()}
        >
          <AppIcon name="common/ellipsis" size={16} />
        </button>
      </MenuTrigger>
      <MenuContent align="end" className="w-[248px]" onCloseAutoFocus={returnFocusToMap}>
        {/* F2 is the edit-label chord, which renames the map when nothing is selected. */}
        <MenuItem icon="flyout/rename" hint={renameChord ?? undefined} onSelect={onRename}>
          {mm("Rename")}
        </MenuItem>
        <MenuItem icon="common/search" hint={findChord ?? undefined} onSelect={onFind}>
          {mm("FindInMap")}
        </MenuItem>
        <MenuSubMenu label={mm("MoveTo")} icon="common/folder">
          <MenuRadioGroup value={here ?? ""} onValueChange={(next) => void moveTo(next || null)}>
            <MenuRadioItem value="">{mm("Title")}</MenuRadioItem>
            {sorted.map((folder) => (
              <MenuRadioItem key={folder.id} value={folder.id}>
                {labels.get(folder.id)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuSubMenu>
        <MenuItem icon="common/copy" onSelect={() => void copy()}>
          {mm("Duplicate")}
        </MenuItem>
        <MenuItem icon="external-link" onSelect={() => tabs.openBeside(`mindmap/${mapId}`)}>
          {t("Sidebar", "OpenInNewTab")}
        </MenuItem>
        <MenuSeparator />
        <MenuItem icon="common/trash" danger onSelect={() => void trash()}>
          {mm("MoveToTrash")}
        </MenuItem>
        <MenuSeparator />
        <div className="px-2 pb-1.5 pt-1 text-[12px] leading-5 tabular-nums text-ink-3" data-testid="map-menu-footer">
          <div>{mm("MapCountsFormat", { 0: nodes, 1: links })}</div>
          {edited ? <div>{t("Notes", "EditedFormat", { 0: edited })}</div> : null}
        </div>
      </MenuContent>
    </Menu>
  )
}
