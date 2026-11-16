import type { TranslateFn } from "@/i18n/types"
import { formatSmart } from "@/lib/relative-date"

import type { FolderCardModel } from "./shelf"

export function folderMeta(t: TranslateFn, language: string, folder: FolderCardModel, dueCount = 0): string {
  const count = folder.mapCount
  const updated = folder.modifiedAt ? formatSmart(folder.modifiedAt, Date.now(), t, language) : ""
  if (dueCount > 0) {
    return updated
      ? t("Mindmap", "FolderHeaderDueFormat", { 0: count, 1: dueCount, 2: updated })
      : t("Mindmap", "FolderHeaderDueUndatedFormat", { 0: count, 1: dueCount })
  }
  return updated
    ? t("Mindmap", "FolderMetaFormat", { 0: count, 1: updated })
    : t("Mindmap", "FolderCountFormat", { 0: count })
}
