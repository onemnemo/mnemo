import type { TransferWarningDto } from "@/api/types"
import { pluralKey, tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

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

// Reported once per file and added up into one line.
const SUMMED = new Set(["MarkdownImagesMissing"])

function summed(warnings: readonly TransferWarningDto[]): TransferWarningDto[] {
  const totals = new Map<string, TransferWarningDto>()
  const rest: TransferWarningDto[] = []
  for (const warning of warnings) {
    if (!SUMMED.has(warning.key)) {
      rest.push(warning)
      continue
    }
    const count = (totals.get(warning.key)?.count ?? 0) + (warning.count ?? 0)
    totals.set(warning.key, { ...warning, count, params: { count: String(count) } })
  }
  return [...rest, ...totals.values()]
}

const MAX_EXAMPLES = 3

const REASON_CODES = new Set(["Missing", "Damaged", "Unreadable", "Unsupported"])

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

// The host sends a reason code. It never sends exception text.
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

export function hasWarningLines(warnings: readonly TransferWarningDto[]): boolean {
  return warnings.some((warning) => warning.severity !== "info")
}

// Spliced reasons end before a period so one is removed to avoid doubling.
export function withoutTrailingPeriod(text: string): string {
  const trimmed = text.trim()
  if (trimmed.endsWith("...")) return trimmed
  return trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed
}

function reasonFor(t: TranslateFn, spec: GroupSpec, warning: TransferWarningDto): string | null {
  if (!spec.reasonParam) return null
  const reason = withoutTrailingPeriod(reasonText(t, warning.params[spec.reasonParam] ?? ""))
  return reason.length > 0 ? reason : null
}

// The reason is normalised as displayed so X and X. group together.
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

export function groupedWarningLines(t: TranslateFn, warnings: readonly TransferWarningDto[]): string[] {
  const members = new Map<string, TransferWarningDto[]>()
  const slots: (TransferWarningDto | string)[] = []

  for (const warning of summed(warnings)) {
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
