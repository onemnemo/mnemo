import { formatCount, tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

import type { FolderCardModel } from "./shelf"

export function folderMeta(t: TranslateFn, language: string, folder: FolderCardModel, dueCount = 0): string {
  const maps = tPlural(t, "Mindmap", { one: "MapsCountOne", many: "MapsCountMany" }, folder.mapCount, undefined, language)
  return dueCount > 0 ? t("Mindmap", "FolderMetaDueFormat", { 0: maps, 1: formatCount(dueCount, language) }) : maps
}
