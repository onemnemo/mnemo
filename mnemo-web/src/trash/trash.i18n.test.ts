import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, resolves } from "@/i18n/test-bundle"

const KIND_KEYS = [
  "KindNote",
  "KindMindmap",
  "KindDeck",
  "KindCard",
  "KindFact",
  "KindLibraryFolder",
] as const

const RETENTION_KEYS = ["ExpiresSoon", "ExpiresHour", "ExpiresHours", "ExpiresDay", "ExpiresDays"] as const

const UNDO_KEYS = [
  "DeletedOneFormat",
  "DeletedManyFormat",
  "MovingManyFormat",
  "KeptForDays_one",
  "KeptForDays_other",
  "Undo",
  "UndoIncomplete",
  "UndoFailed",
] as const

const PAGE_KEYS = [
  "Title",
  "SearchPlaceholder",
  "EmptyTrash",
  "EmptyTrashConfirm",
  "EmptyDone_one",
  "EmptyDone_other",
  "EmptyBlocked_one",
  "EmptyBlocked_other",
  "LoadMore",
  "NoMatches",
  "EmptyTitle",
  "Unavailable",
  "Restore",
  "RestoreInto",
  "DeleteForever",
  "DeleteForeverConfirmFormat",
  "SourceUnavailable",
  "Contained_one",
  "Contained_other",
  "NoDecks",
] as const

const OUTCOME_KEYS = [
  "RestoredFormat",
  "RestoredToRootFormat",
  "RestoreContainerHeld",
  "RestoreNeedsDestination",
  "RestoreNoLongerGenerated",
  "RestoreMissing",
  "PurgeBlocked_one",
  "PurgeBlocked_other",
  "PurgeBlockedByFormat",
  "PurgedFormat",
] as const

const TABLE_KEYS = [
  "TipLabel",
  "TipBody_one",
  "TipBody_other",
  "ColName",
  "ColFrom",
  "ColDeleted",
  "ColLeft",
  "ColActions",
  "TopLevel",
  "FilterLabel",
  "ChipAll",
  "KindPluralNote",
  "KindPluralMindmap",
  "KindPluralDeck",
  "KindPluralCard",
  "KindPluralFact",
  "KindPluralLibraryFolder",
  "EmptyKeep_one",
  "EmptyKeep_other",
] as const

const SELECTION_KEYS = [
  "SelectAll",
  "SelectRowFormat",
  "Selected_one",
  "Selected_other",
  "SelectionLabel",
  "ClearSelection",
  "DeleteForeverTitle",
  "EmptyTrashTitle",
  "DeleteSelectedConfirm_one",
  "DeleteSelectedConfirm_other",
  "BulkRestored_one",
  "BulkRestored_other",
  "BulkRestoredSome_one",
  "BulkRestoredSome_other",
  "BulkRestoredNone",
] as const

const TRASH_KEYS = [
  ...KIND_KEYS,
  ...RETENTION_KEYS,
  ...UNDO_KEYS,
  ...PAGE_KEYS,
  ...OUTCOME_KEYS,
  ...TABLE_KEYS,
  ...SELECTION_KEYS,
] as const

const FORMAT_KEYS = TRASH_KEYS.filter((key) => key.endsWith("Format") || key.startsWith("Expires")).filter(
  (key) => key !== "ExpiresSoon",
)

const PAIR_KEYS = TRASH_KEYS.filter((key) => key.endsWith("_one") || key.endsWith("_other"))

describe("Trash translations", () => {
  const bundle = mergedEnglishBundle()

  it.each(TRASH_KEYS)("resolves Trash/%s", (key) => {
    expect(resolves(bundle, "Trash", key), `Trash/${key} is missing from the merged bundle`).toBe(true)
  })

  it("carries no strings the surface cannot reach", () => {
    const written = Object.keys(bundle.Trash ?? {})
    expect(written.filter((key) => !TRASH_KEYS.includes(key as (typeof TRASH_KEYS)[number]))).toEqual([])
  })

  it.each(FORMAT_KEYS)("keeps the placeholder in Trash/%s", (key) => {
    expect(bundle.Trash?.[key] ?? "").toContain("{0}")
  })

  it.each(PAIR_KEYS)("reads the count in Trash/%s", (key) => {
    expect(bundle.Trash?.[key] ?? "").toContain("{count}")
  })

  it("keeps the page title in its own namespace", () => {
    expect(resolves(bundle, "Trash", "Title")).toBe(true)
    expect(resolves(bundle, "Settings", "TrashCategoryTitle")).toBe(false)
  })

  it("has no subtitle key", () => {
    expect(resolves(bundle, "Settings", "TrashSubtitle")).toBe(false)
  })
})
