import { useMemo } from "react"

import { describeError } from "@/api/error-copy"
import { navigate } from "@/app/router"
import { tabs } from "@/app/tabs/store"
import { AppIcon } from "@/components/icon/AppIcon"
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
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { useShortcutLabel } from "@/keybinds/store"
import { useLibraryData } from "@/library/api"
import { toast } from "@/stores/toast"

import { useDuplicateMindmap } from "../api"
import { barIconButton, keepCanvasFocus } from "../chrome/bar-button"
import { useLibraryActions } from "../library/useLibraryActions"
import { returnFocusToMap } from "./route-guards"
import { folderLabels } from "./trail"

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
  const language = useI18nStore((state) => state.language)
  const renameChord = useShortcutLabel("mindmap.edit-edge-label")
  const findChord = useShortcutLabel("mindmap.find")
  const { folders, items } = useLibraryData()
  const { fileMap, deleteMap } = useLibraryActions()
  const duplicate = useDuplicateMindmap({ silentError: true })

  const here = items.find((item) => item.kind === "map" && item.id === mapId)?.folderId ?? null
  const sorted = useMemo(() => [...folders].sort((a, b) => a.name.localeCompare(b.name)), [folders])
  const labels = useMemo(() => folderLabels(folders), [folders])
  const edited = useMemo(() => {
    if (!modifiedAt) return null
    const format = new Intl.DateTimeFormat(intlLocale(language), { dateStyle: "medium", timeStyle: "short" })
    return format.format(new Date(modifiedAt))
  }, [language, modifiedAt])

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
          <MenuRadioGroup value={here ?? ""} onValueChange={(next) => void fileMap(mapId, next || null)}>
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
