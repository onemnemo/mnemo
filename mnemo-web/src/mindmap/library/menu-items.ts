import type { IconName } from "@/components/icon/icon-registry"
import type { TranslateFn } from "@/i18n/types"

export interface LibraryMenuItem {
  readonly kind: "item"
  readonly id: string
  readonly label: string
  readonly icon?: IconName
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly run: () => void
}

export interface LibraryMenuSeparator {
  readonly kind: "separator"
  readonly id: string
}

export type LibraryMenuEntry = LibraryMenuItem | LibraryMenuSeparator

export interface MapMenuHandlers {
  readonly favourite?: { readonly on: boolean; readonly toggle: () => void }
  readonly peek: () => void
  readonly rename: () => void
  readonly duplicate: () => void
  readonly export: () => void
  readonly remove: () => void
}

export interface FolderMenuHandlers {
  readonly rename: () => void
  readonly import: () => void
  readonly export: () => void
  readonly remove: () => void
}

export function mapMenuItems({ t, on }: { t: TranslateFn; on: MapMenuHandlers }): readonly LibraryMenuEntry[] {
  const mm = (key: string) => t("Mindmap", key)

  const star: LibraryMenuEntry[] = on.favourite
    ? [
        {
          kind: "item",
          id: "favourite",
          label: on.favourite.on ? t("Notes", "Unfavourite") : t("Notes", "Favourite"),
          icon: on.favourite.on ? "common/star-filled" : "common/star",
          run: on.favourite.toggle,
        },
      ]
    : []

  return [
    ...star,
    { kind: "item", id: "peek", label: t("App", "PeekOpenInSidePeek"), icon: "common/panel-right", run: on.peek },
    { kind: "item", id: "rename", label: mm("Rename"), icon: "flyout/rename", run: on.rename },
    { kind: "item", id: "duplicate", label: mm("Duplicate"), icon: "common/copy", run: on.duplicate },
    { kind: "item", id: "export", label: mm("Export"), icon: "common/upload", run: on.export },
    { kind: "separator", id: "sep.delete" },
    { kind: "item", id: "delete", label: mm("Delete"), icon: "common/trash", danger: true, run: on.remove },
  ]
}

export function folderMenuItems({
  t,
  mapCount,
  on,
}: {
  t: TranslateFn
  mapCount: number
  on: FolderMenuHandlers
}): readonly LibraryMenuEntry[] {
  const mm = (key: string) => t("Mindmap", key)

  return [
    { kind: "item", id: "rename", label: mm("Rename"), icon: "flyout/rename", run: on.rename },
    { kind: "item", id: "import", label: mm("ImportHere"), icon: "common/download", run: on.import },
    { kind: "item", id: "export", label: mm("Export"), icon: "common/upload", disabled: mapCount === 0, run: on.export },
    { kind: "separator", id: "sep.delete" },
    { kind: "item", id: "delete", label: mm("Delete"), icon: "common/trash", danger: true, run: on.remove },
  ]
}
