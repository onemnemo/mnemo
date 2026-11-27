import type { TransferWarningDto } from "@/api/types"
import { pluralKey, tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

// Groups repeated import warnings into one line with a count and a few example names, so a
// large Anki import's media warnings do not bury the rest of the notice. The host still logs
// the full list.

/**
 * How one warning key is grouped: which param names the item, and which carries the reason.
 * `noReasonKey` is the sentence used when the reason resolves to nothing. Keys not listed
 * render one per line.
 */
type GroupSpec =
  | { groupedKey: string; identityParam: string; reasonParam?: undefined; noReasonKey?: undefined }
  | { groupedKey: string; identityParam: string; reasonParam: string; noReasonKey: string }

const GROUPABLE: Readonly<Record<string, GroupSpec>> = {
  AnkiMediaImportFailed: {
    groupedKey: "AnkiMediaImportFailedCount",
    identityParam: "mediaName",
    reasonParam: "error",
    noReasonKey: "AnkiMediaImportFailedNoReasonCount",
  },
  AnkiMediaImportFailedUnknown: { groupedKey: "AnkiMediaImportFailedUnknownCount", identityParam: "mediaName" },
  AnkiMediaNotFound: { groupedKey: "AnkiMediaNotFoundCount", identityParam: "mediaName" },
  AnkiDeckImportFailed: {
    groupedKey: "AnkiDeckImportFailedCount",
    identityParam: "deckName",
    reasonParam: "error",
    noReasonKey: "AnkiDeckImportFailedNoReasonCount",
  },
  AnkiEntryUnpackFailed: {
    groupedKey: "AnkiEntryUnpackFailedCount",
    identityParam: "entryName",
    reasonParam: "error",
    noReasonKey: "AnkiEntryUnpackFailedNoReasonCount",
  },
  NoteImportFailed: {
    groupedKey: "NoteImportFailedCount",
    identityParam: "noteTitle",
    reasonParam: "error",
    noReasonKey: "NoteImportFailedNoReasonCount",
  },
  NoteFolderImportFailed: {
    groupedKey: "NoteFolderImportFailedCount",
    identityParam: "folderName",
    reasonParam: "error",
    noReasonKey: "NoteFolderImportFailedNoReasonCount",
  },
  MindmapImportFailed: {
    groupedKey: "MindmapImportFailedCount",
    identityParam: "mapTitle",
    reasonParam: "error",
    noReasonKey: "MindmapImportFailedNoReasonCount",
  },
  SettingsKeyNotAllowed: { groupedKey: "SettingsKeyNotAllowedCount", identityParam: "settingKey" },
}

/** Names collected into a grouped warning's "for example" list. */
const MAX_EXAMPLES = 3

const REASON_CODES = new Set(["Missing", "Damaged", "Unreadable", "Unsupported"])

/** Warnings with a ": {error}" tail, and the key that says the same without a reason. */
const WITHOUT_REASON: Readonly<Record<string, string>> = {
  AnkiPackageUnreadable: "AnkiPackageUnreadableNoReason",
  AnkiDeckImportFailed: "AnkiDeckImportFailedNoReason",
  AnkiEntryUnpackFailed: "AnkiEntryUnpackFailedNoReason",
  AnkiMediaTableUnreadable: "AnkiMediaTableUnreadableNoReason",
  AnkiMediaImportFailed: "AnkiMediaImportFailedUnknown",
  PackagePreviewFailed: "PackagePreviewFailedNoReason",
  UploadPreviewFailed: "UploadPreviewFailedNoReason",
  NoteFolderImportFailed: "NoteFolderImportFailedNoReason",
  NoteImportFailed: "NoteImportFailedNoReason",
  MindmapImportFailed: "MindmapImportFailedNoReason",
}

/** The reason param in the reader's language. The host sends a code, never the exception text. An unknown reason is empty. */
function reasonText(t: TranslateFn, value: string): string {
  if (REASON_CODES.has(value)) return t("TransferWarnings", `Reason${value}`)
  return value === "Unknown" ? "" : value
}

function withReason(t: TranslateFn, warning: TransferWarningDto): TransferWarningDto {
  const error = warning.params.error
  if (error === undefined) return warning
  const text = reasonText(t, error)
  const noReason = WITHOUT_REASON[warning.key]
  if (text === "" && noReason) {
    const { error: _dropped, ...rest } = warning.params
    return { ...warning, key: noReason, params: rest }
  }
  return { ...warning, params: { ...warning.params, error: text } }
}

/** One warning as display text, in the form its count takes when the host sent one. */
export function transferWarningText(t: TranslateFn, source: TransferWarningDto, locale?: string): string {
  const warning = withReason(t, source)
  if (warning.count != null && !warning.oneKey) {
    return tPlural(t, "TransferWarnings", warning.key, warning.count, warning.params, locale)
  }
  const key =
    warning.oneKey && warning.count != null
      ? pluralKey({ one: warning.oneKey, many: warning.key }, warning.count, locale)
      : warning.key
  return t("TransferWarnings", key, warning.params)
}

/** True when any line is a problem rather than news, so the notice reads as a warning. */
export function hasWarningLines(warnings: readonly TransferWarningDto[]): boolean {
  return warnings.some((warning) => warning.severity !== "info")
}

/**
 * Trims one trailing period so a reason spliced into "{reason}. For example" does not double
 * it. An ellipsis is left alone.
 */
export function withoutTrailingPeriod(text: string): string {
  const trimmed = text.trim()
  if (trimmed.endsWith("...")) return trimmed
  return trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed
}

/** The reason text for a group, or null when the key has none or it resolved to nothing. */
function reasonFor(t: TranslateFn, spec: GroupSpec, warning: TransferWarningDto): string | null {
  if (!spec.reasonParam) return null
  const reason = withoutTrailingPeriod(reasonText(t, warning.params[spec.reasonParam] ?? ""))
  return reason.length > 0 ? reason : null
}

/**
 * The warning's key plus every param except the item's name, or null when it cannot group. The
 * reason is normalised as displayed, so "X" and "X." group together.
 */
function groupKeyOf(warning: TransferWarningDto): string | null {
  const spec = GROUPABLE[warning.key]
  if (!spec || warning.params[spec.identityParam] === undefined) return null

  const rest = Object.keys(warning.params)
    .filter((name) => name !== spec.identityParam)
    .sort()
    .map((name) => {
      const value = name === spec.reasonParam ? withoutTrailingPeriod(warning.params[name] ?? "") : warning.params[name]
      return `${name}=${value}`
    })
  return `${warning.key}\u0000${rest.join("\u0000")}`
}

/** Quoted example names, with a count of the rest past the cap. */
function formatExamples(t: TranslateFn, names: readonly string[]): string {
  const shown = names.slice(0, MAX_EXAMPLES).map((name) => t("TransferWarnings", "ExampleItemFormat", { name }))
  const remaining = names.length - shown.length
  return remaining > 0
    ? t("TransferWarnings", "GroupedExamplesMoreFormat", { examples: shown.join(", "), count: remaining })
    : shown.join(", ")
}

function renderGroup(t: TranslateFn, members: readonly TransferWarningDto[]): string {
  const spec = GROUPABLE[members[0].key]!
  const examples = formatExamples(
    t,
    members.map((member) => member.params[spec.identityParam]),
  )
  const reason = reasonFor(t, spec, members[0])

  if (spec.reasonParam && reason === null) {
    return t("TransferWarnings", spec.noReasonKey, { count: members.length, examples })
  }
  return t("TransferWarnings", spec.groupedKey, {
    count: members.length,
    reason: reason ?? "",
    examples,
  })
}

/**
 * A transfer result's warnings as display lines in first-seen order, repeats collapsed into one
 * grouped line. A warning with no repeat renders as it would alone.
 */
export function groupedWarningLines(t: TranslateFn, warnings: readonly TransferWarningDto[]): string[] {
  const members = new Map<string, TransferWarningDto[]>()
  // A lone warning, or a group key recorded where its first member appeared.
  const slots: (TransferWarningDto | string)[] = []

  for (const warning of warnings) {
    const key = groupKeyOf(warning)
    if (key === null) {
      slots.push(warning)
      continue
    }
    const existing = members.get(key)
    if (existing) {
      existing.push(warning)
    } else {
      members.set(key, [warning])
      slots.push(key)
    }
  }

  return slots.map((slot) => {
    if (typeof slot !== "string") return transferWarningText(t, slot)
    const group = members.get(slot)!
    return group.length === 1 ? transferWarningText(t, group[0]) : renderGroup(t, group)
  })
}
