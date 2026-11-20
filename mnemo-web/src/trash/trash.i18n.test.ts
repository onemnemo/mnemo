/**
 * The trash surface reads every one of its strings through `t("Trash", ...)`, and translate.ts
 * returns a miss as the bare key rather than failing anything, so a key that was never written
 * ships as the literal `RestoreContainerHeld` in a toast. Eight of the keys are never named at a
 * call site at all (the kind labels and the expiry fragments are picked by lookup), so a grep
 * would not find them either. This pins the whole namespace in both directions: every key the
 * code can ask for exists, and every key that exists is one the code can ask for.
 */
import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, resolves } from "@/i18n/test-bundle"

/** Chosen by kind, in kinds.ts, so no call site names them. */
const KIND_KEYS = [
  "KindNote",
  "KindMindmap",
  "KindDeck",
  "KindCard",
  "KindFact",
  "KindLibraryFolder",
] as const

/** Chosen by how much time is left, in retention.ts. */
const RETENTION_KEYS = ["ExpiresSoon", "ExpiresHour", "ExpiresHours", "ExpiresDay", "ExpiresDays"] as const

/** The delete toast and its undo button. */
const UNDO_KEYS = [
  "DeletedOneFormat",
  "DeletedManyFormat",
  "KeptForDaysOne",
  "KeptForDaysMany",
  "Undo",
  "UndoIncomplete",
  "UndoFailed",
] as const

/** The page, its toolbar and one row. */
const PAGE_KEYS = [
  "SearchPlaceholder",
  "EmptyTrash",
  "EmptyTrashConfirm",
  "EmptyDoneOne",
  "EmptyDoneMany",
  "EmptyBlockedOne",
  "EmptyBlockedMany",
  "LoadMore",
  "NoMatches",
  "EmptyTitle",
  "Unavailable",
  "Restore",
  "RestoreInto",
  "DeleteForever",
  "DeleteForeverConfirmFormat",
  "SourceUnavailable",
  "ContainedOne",
  "ContainedMany",
  "NoDecks",
] as const

/** One per restore outcome the server can report, plus the two ways a purge is refused. */
const OUTCOME_KEYS = [
  "RestoredFormat",
  "RestoredToRootFormat",
  "RestoreContainerHeld",
  "RestoreNeedsDestination",
  "RestoreNoLongerGenerated",
  "RestoreMissing",
  "PurgeBlockedFormat",
  "PurgeBlockedByFormat",
  "PurgedFormat",
] as const

/** The title and its keep-time tip, the table's columns, and the plural kind names on the chips. */
const TABLE_KEYS = [
  "TipLabel",
  "TipTitleOne",
  "TipTitleMany",
  "TipBody",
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
  "EmptyKeepOne",
  "EmptyKeepMany",
] as const

/** Selecting rows, the bulk bar, and the questions that confirm a destructive step. */
const SELECTION_KEYS = [
  "SelectAll",
  "SelectRowFormat",
  "SelectedOne",
  "SelectedMany",
  "SelectionLabel",
  "ClearSelection",
  "DeleteForeverTitle",
  "EmptyTrashTitle",
  "DeleteSelectedConfirmFormat",
  "BulkRestoredFormat",
  "BulkRestoredSomeFormat",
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

/** Every key whose copy has somewhere to put a value. */
const FORMAT_KEYS = TRASH_KEYS.filter((key) => key.endsWith("Format") || key.startsWith("Expires")).filter(
  (key) => key !== "ExpiresSoon",
)

/** One and Many halves of a count pair, which read `{count}`. */
const PAIR_KEYS = TRASH_KEYS.filter((key) => key.endsWith("One") || key.endsWith("Many"))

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

  it("names the page the title reads from", () => {
    expect(resolves(bundle, "Settings", "TrashCategoryTitle")).toBe(true)
  })

  it("no longer carries the subtitle the page dropped", () => {
    expect(resolves(bundle, "Settings", "TrashSubtitle")).toBe(false)
  })
})
