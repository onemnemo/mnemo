import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

import { isPackage, PAYLOAD_OF, type Sink } from "./route"
import type { ImportRow, SinkRow } from "./useLibraryImport"

const COUNT_KEY: Record<Exclude<Sink, "database">, string> = { notes: "ImportPages", cards: "ImportCards", maps: "ImportMaps" }
const PACKAGE_KEY: Record<Exclude<Sink, "database">, string> = { notes: "ImportPages", cards: "ImportDecks", maps: "ImportMaps" }

// The short names the library uses. Any other format keeps the name the Host gives it.
const FORMAT_KEY: Record<string, string> = {
  "notes.markdown": "TransferFormatMarkdown",
  "flashcards.anki": "ImportFormatAnki",
  "flashcards.csv": "TransferFormatCsv",
}

function formatName(t: TranslateFn, row: SinkRow): string | undefined {
  const key = row.formatId ? FORMAT_KEY[row.formatId] : undefined
  return key ? t("Common", key) : row.formatName
}

function databaseDetail(t: TranslateFn, row: SinkRow): string[] {
  return [
    typeof row.columns === "number" ? tPlural(t, "Common", "ImportColumns", row.columns) : null,
    typeof row.rows === "number" ? tPlural(t, "NotesEditor", "DatabaseCsvRows", row.rows) : null,
  ].filter((part): part is string => part !== null)
}

/** What the file holds, in the words the library uses. */
export function describeImport(t: TranslateFn, row: ImportRow): string | null {
  if (row.status !== "ready") return null
  const first = row.parts[0]
  if (!first) return null
  if (isPackage(row.name)) {
    return row.parts
      .flatMap(({ sink, row: part }) => {
        if (sink === "database") return []
        // A package the Host could not inspect has no evidence, so its own count stands in.
        if (!part.evidence) return typeof part.count === "number" ? [tPlural(t, "Common", COUNT_KEY[sink], part.count)] : []
        const payload = part.evidence.payloads.find((entry) => entry.payloadType === PAYLOAD_OF[sink])
        return payload ? [tPlural(t, "Common", PACKAGE_KEY[sink], payload.inPackage)] : []
      })
      .join(" · ") || null
  }
  if (first.sink === "database") {
    const detail = databaseDetail(t, first.row)
    return (row.switchable ? detail : [t("Common", "ImportAsDatabase"), ...detail]).join(" · ") || null
  }
  const count = typeof first.row.count === "number" ? tPlural(t, "Common", COUNT_KEY[first.sink], first.row.count) : null
  return [row.switchable ? null : formatName(t, first.row), count].filter(Boolean).join(" · ") || null
}
