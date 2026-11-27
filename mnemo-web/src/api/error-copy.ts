/**
 * The words for a failed request.
 *
 * Every failing Host response carries a stable code beside its sentence. The sentence is written
 * once, in C#, in English, and used to reach the toast verbatim, which meant four readers out of
 * five saw a language they did not choose under a title in their own. The code is what this build
 * can put words to: one key per code, under the Errors namespace, so a refusal is worded once for
 * every surface that can receive it.
 */

import { KeyedError } from "@/i18n/keyed-error"
import type { TranslateFn } from "@/i18n/types"

import { ApiError } from "./client"

const ERRORS = "Errors"

/**
 * Translation keys under the Errors namespace, by the code the Host answers with.
 *
 * A code that is missing here is worded as a generic failure. Codes the client already guards
 * against, such as a malformed request, stay out on purpose.
 */
export const ERROR_KEYS: Readonly<Record<string, string>> = {
  internal_error: "InternalError",
  not_found: "NotFound",
  notes_migrating: "NotesMigrating",
  library_migrating: "LibraryMigrating",
  trash_reconciling: "TrashReconciling",
  unknown_deck: "UnknownDeck",
  unknown_card: "UnknownCard",
  unknown_fact: "UnknownFact",
  unknown_card_type: "UnknownCardType",
  card_type_in_use: "CardTypeInUse",
  unknown_preset: "UnknownPreset",
  preset_protected: "PresetProtected",
  preset_in_use: "PresetInUse",
  unknown_session: "UnknownSession",
  unknown_note: "UnknownNote",
  unknown_folder: "UnknownFolder",
  unknown_mindmap: "UnknownMindmap",
  unknown_grant: "UnknownGrant",
  invalid_name: "InvalidName",
  invalid_value: "InvalidValue",
  invalid_limit: "InvalidLimit",
  invalid_retention: "InvalidRetention",
  invalid_steps: "InvalidSteps",
  invalid_auto_reveal: "InvalidAutoReveal",
  invalid_day_start: "InvalidDayStart",
  invalid_leech_threshold: "InvalidLeechThreshold",
  invalid_leech_action: "InvalidLeechAction",
  invalid_root: "InvalidRoot",
  nothing_to_capture: "NothingToCapture",
  built_in_template: "BuiltInTemplate",
  invalid_upload: "InvalidUpload",
  empty_upload: "EmptyUpload",
  file_too_large: "FileTooLarge",
  unsupported_image: "UnsupportedImage",
  unsupported_format: "UnsupportedFormat",
  no_uploads: "NoUploads",
  too_many_files: "TooManyFiles",
  invalid_conflict_policy: "InvalidConflictPolicy",
  pdf_unavailable: "PdfUnavailable",
  pdf_failed: "PdfFailed",
  write_failed: "WriteFailed",
  invalid_file_name: "InvalidFileName",
  export_failed: "ExportFailed",
  backup_not_found: "BackupNotFound",
  backup_manifest_missing: "BackupInvalid",
  backup_manifest_invalid: "BackupInvalid",
  backup_format_unsupported: "BackupInvalid",
  backup_version_unsupported: "BackupInvalid",
  backup_version_newer: "BackupNewer",
  backup_app_newer: "BackupNewer",
  backup_duplicate_path: "BackupUnsafe",
  backup_path_unsafe: "BackupUnsafe",
  backup_directory_entry: "BackupUnsafe",
  backup_link_rejected: "BackupUnsafe",
  backup_unknown_file: "BackupUnsafe",
  backup_too_large: "BackupTooLarge",
  backup_too_many_files: "BackupTooLarge",
  backup_database_missing: "BackupDatabaseInvalid",
  backup_database_invalid: "BackupDatabaseInvalid",
  backup_database_unavailable: "CurrentDataUnavailable",
  backup_database_busy: "BackupDatabaseBusy",
  backup_inspection_failed: "BackupInvalid",
  backup_file_missing: "BackupDamaged",
  backup_size_mismatch: "BackupDamaged",
  backup_checksum_failed: "BackupDamaged",
  backup_failed: "BackupFailed",
  restore_stage_failed: "RestoreFailed",
  restore_recovery_pending: "RestoreRecoveryPending",
  restore_not_staged: "BackupSelectionLapsed",
  restart_unavailable: "RestartUnavailable",
  unknown_backup_grant: "BackupSelectionLapsed",
  profile_backup_requires_restore: "ProfileBackupRequiresRestore",
  card_has_material: "CardHasMaterial",
  invalid_card_type: "InvalidCardType",
  invalid_fact: "InvalidFact",
  too_many_attachments: "TooManyAttachments",
  no_cards: "NothingSelected",
  no_facts: "NothingSelected",
  no_entries: "NothingSelected",
  no_decks: "NothingSelected",
  no_notes: "NothingSelected",
  no_maps: "NothingSelected",
  markdown_single_note: "MarkdownSingleNote",
  rev_conflict: "RevConflict",
  missing_directory: "MissingDirectory",
  invalid_parent: "InvalidParent",
  update_unsupported: "UpdateUnsupported",
  nothing_to_download: "NoUpdateToDownload",
  not_ready: "NoUpdateToApply",
  proofing_loading: "ProofingLoading",
  proofing_language_unknown: "ProofingLanguageUnknown",
  nothing_tested: "NothingTested",
  library_migration_failed: "LibraryMigrationFailed",
  overview_layout_unreadable: "OverviewLayoutUnreadable",
  overview_layout_unwritable: "OverviewLayoutUnwritable",
}

/**
 * What a failure toast says under its title.
 *
 * The Host's code is chosen over its sentence wherever this build knows the code, and a surface
 * with wording of its own for a code passes it in and wins. A code this build does not know, and a
 * failure without a stable code, get the shared generic wording. The Host's English sentence and
 * browser or operating system messages are never shown.
 *
 * @param own Wording the calling surface has for particular codes, already translated.
 */
export function describeError(
  t: TranslateFn,
  error: unknown,
  own: Readonly<Record<string, string>> = {},
): string | undefined {
  if (error instanceof KeyedError) return t(error.ns, error.key)
  if (error instanceof ApiError && error.code !== undefined) {
    const wording = own[error.code]
    if (wording !== undefined) return wording
    const key = ERROR_KEYS[error.code]
    return t(ERRORS, key ?? "RequestFailed")
  }
  return error instanceof Error ? t(ERRORS, "RequestFailed") : undefined
}
