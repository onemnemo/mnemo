import { useCallback } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { type PickerGroup, SearchPickerContent } from "@/components/ui/search-picker"
import { useT } from "@/i18n/useT"

import { folderPickerEntries } from "./folder-picker-items"
import type { LibraryFolder } from "./types"

const ROOT = ""

/** Picks a library folder, or the module's top level, for a Move to folder action. */
export function FolderPickerContent({
  folders,
  rootLabel,
  rootIcon,
  label,
  currentId,
  onPick,
  side,
  align,
  onCloseAutoFocus,
}: {
  folders: readonly LibraryFolder[]
  /** The module's top level, listed first. */
  rootLabel: string
  rootIcon: IconName
  label: string
  currentId: string | null
  onPick: (folderId: string | null) => void
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
  onCloseAutoFocus?: (event: Event) => void
}) {
  const t = useT()
  const groups = useCallback(
    (query: string): PickerGroup[] => {
      const entries = folderPickerEntries(folders, query)
      const showRoot = !query.trim() || rootLabel.toLowerCase().includes(query.trim().toLowerCase())
      const items = [
        ...(showRoot ? [{ id: ROOT, label: rootLabel, icon: <AppIcon name={rootIcon} size={15} className="shrink-0 text-ink-3" /> }] : []),
        ...entries.map((entry) => ({
          ...entry,
          icon: <AppIcon name="common/folder" size={15} className="shrink-0 text-ink-3" />,
        })),
      ]
      return items.length ? [{ key: "folders", items }] : []
    },
    [folders, rootLabel, rootIcon],
  )

  return (
    <SearchPickerContent
      groups={groups}
      label={label}
      placeholder={t("Library", "SearchFolders")}
      emptyLabel={t("GlobalSearch", "NoResults")}
      currentId={currentId ?? ROOT}
      onPick={(id) => onPick(id === ROOT ? null : id)}
      side={side}
      align={align}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  )
}
