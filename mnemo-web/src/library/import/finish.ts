import type { QueryClient } from "@tanstack/react-query"

import { importResultNotice } from "@/components/transfer/import-result"
import type { ImportOutcome } from "@/components/transfer/useImportQueue"
import { databaseListKey } from "@/databases/api"
import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"
import { invalidateLibrary } from "@/library/keys"
import { mindmapKey } from "@/mindmap/api"
import { refreshNotesAfterImport } from "@/notes/api"
import { toast } from "@/stores/toast"

import type { Sink } from "./route"
import { mergeOutcomes, type SinkResult } from "./useLibraryImport"

type Outcomes = readonly { sink: Sink; outcome: ImportOutcome<SinkResult> }[]

/** Refreshes only the modules the import wrote to. */
export async function refreshAfterImport(client: QueryClient, outcomes: Outcomes): Promise<void> {
  const touched = new Set(outcomes.map(({ sink }) => sink))
  if (touched.has("notes") || touched.has("database")) await refreshNotesAfterImport(client)
  if (touched.has("database")) void client.invalidateQueries({ queryKey: databaseListKey })
  if (touched.has("cards")) await client.invalidateQueries({ queryKey: ["flashcards"] })
  if (touched.has("maps")) await client.invalidateQueries({ queryKey: mindmapKey })
  invalidateLibrary(client)
}

export function importedPhrase(t: TranslateFn, result: SinkResult): string {
  return [
    ["ImportPages", result.importedNotes],
    ["ImportDatabases", result.importedDatabases],
    ["ImportCards", result.importedCards],
    ["ImportMaps", result.importedMaps],
  ]
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0)
    .map(([key, count]) => tPlural(t, "Common", key, count))
    .join(", ")
}

/** Shows nothing after the dialog has closed. Returns the page to open when the import made exactly one. */
export function announceLibraryImport(t: TranslateFn, outcomes: Outcomes): { told: boolean; open: string | null } {
  const { result, extra, closed } = mergeOutcomes(t, outcomes)
  if (closed) return { told: false, open: null }
  if (!result) {
    toast.warning(t("Common", "ImportFailedTitle"), { description: extra.join("\n") || undefined })
    return { told: false, open: null }
  }
  const lines = result.lines ?? []
  const failed = result.failedFiles > 0 || result.succeededFiles === 0
  const notice = importResultNotice(t, result, importedPhrase(t, result), failed ? [...extra, ...lines] : extra)
  const description = [notice.description, ...(failed ? [] : lines)].filter(Boolean).join("\n")
  const report = notice.tone === "success" && lines.length === 0 ? toast.success : toast.warning
  report(t("Common", notice.titleKey), { description: description || undefined })
  // Nothing was imported. The dialog stays open with its files for another try.
  if (result.succeededFiles === 0) return { told: false, open: null }

  const opened = result.openNoteIds ?? []
  const made = (result.importedNotes ?? 0) + (result.importedDatabases ?? 0)
  const others = (result.importedCards ?? 0) + (result.importedMaps ?? 0)
  return { told: true, open: made === 1 && others === 0 && opened.length === 1 ? opened[0] : null }
}
