import { useState } from "react"

import { describeError } from "@/api/error-copy"
import { navigate } from "@/app/router"
import { tabs } from "@/app/tabs/store"
import { AppIcon } from "@/components/icon/AppIcon"
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu"
import { useOpenAfterMenu } from "@/components/ui/menu-focus"
import { Popover, PopoverAnchor } from "@/components/ui/popover"
import { useDateTimeFormat } from "@/i18n/date-time"
import { useT } from "@/i18n/useT"
import { useShortcutLabel } from "@/keybinds/store"
import { FolderPickerContent } from "@/library/FolderPicker"
import { useLibraryData } from "@/library/api"
import { toast } from "@/stores/toast"

import { useDuplicateMindmap } from "../api"
import { barIconButton } from "@/components/shell/pagebar/bar-button"
import { keepCanvasFocus } from "../chrome/keep-canvas-focus"
import { useLibraryActions } from "../library/useLibraryActions"
import { returnFocusToMap } from "./route-guards"

/** The map's actions menu in the page bar: rename, find, move, duplicate, trash and the counts. */
export function MapMenu({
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
  const renameChord = useShortcutLabel("mindmap.edit-edge-label")
  const findChord = useShortcutLabel("mindmap.find")
  const { folders, items } = useLibraryData()
  const { fileMap, deleteMap } = useLibraryActions()
  const duplicate = useDuplicateMindmap({ silentError: true })

  const here = items.find((item) => item.kind === "map" && item.id === mapId)?.folderId ?? null
  const [choosingFolder, setChoosingFolder] = useState(false)
  const moveTo = useOpenAfterMenu(() => setChoosingFolder(true))
  const formatDateTime = useDateTimeFormat()
  const edited = modifiedAt ? formatDateTime(modifiedAt) : null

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
      await deleteMap(mapId)
    } catch {
      navigate("mindmap", mapId)
    }
  }

  return (
    <Popover open={choosingFolder} onOpenChange={setChoosingFolder}>
      <Menu>
        <PopoverAnchor asChild>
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
        </PopoverAnchor>
        <MenuContent
          align="end"
          className="w-[248px]"
          onCloseAutoFocus={(event) => (moveTo.opensDialog() ? event.preventDefault() : returnFocusToMap(event))}
        >
          {/* F2 is the edit-label chord, which renames the map when nothing is selected. */}
          <MenuItem icon="flyout/rename" hint={renameChord ?? undefined} onSelect={onRename}>
            {mm("Rename")}
          </MenuItem>
          <MenuItem icon="common/search" hint={findChord ?? undefined} onSelect={onFind}>
            {mm("FindInMap")}
          </MenuItem>
          <MenuItem icon="common/folder" onSelect={moveTo.choose}>
            {mm("MoveTo")}
          </MenuItem>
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
      <FolderPickerContent
        align="end"
        folders={folders}
        rootLabel={mm("Title")}
        rootIcon="network"
        label={mm("MoveTo")}
        currentId={here}
        onCloseAutoFocus={returnFocusToMap}
        onPick={(folderId) => {
          setChoosingFolder(false)
          void fileMap(mapId, folderId)
        }}
      />
    </Popover>
  )
}
