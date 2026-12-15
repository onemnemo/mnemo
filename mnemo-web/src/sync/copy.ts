import { describeError } from "@/api/error-copy"
import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"
import { formatRelative } from "@/lib/relative-date"

import { formatUntil, type SyncCopy } from "./presentation"

export const SYNC_NS = "Sync"

/** Sync namespace keys for the codes the sync routes refuse with. */
export const SYNC_ERROR_KEYS: Readonly<Record<string, string>> = {
  weak_passphrase: "PassphraseTooShort",
  wrong_passphrase: "WrongPassphrase",
  library_exists: "LibraryExists",
  no_library: "NoLibrary",
  not_signed_in: "NotSignedIn",
  sign_in_in_progress: "SignInInProgress",
  other_instance: "OtherInstance",
  nothing_to_resolve: "NothingToResolve",
  cloud_unavailable: "CloudUnavailable",
  cloud_damaged: "CloudDamagedBody",
  confirm_required: "ConfirmRequired",
  invalid_request: "InvalidRequest",
  already_connected: "AlreadyConnected",
  unsupported: "NotConfigured",
  not_configured: "NotConfigured",
  databases_exist: "DatabasesExist",
}

export function renderSyncCopy(copy: SyncCopy, t: TranslateFn, locale: string, now: number): string {
  if (copy.plural) {
    const { one, many, count } = copy.plural
    return tPlural(t, SYNC_NS, { one, many }, count, copy.params, locale)
  }
  if (!copy.time) return t(SYNC_NS, copy.key, copy.params)
  const when =
    copy.time.direction === "past" ? formatRelative(copy.time.at, now, t) : formatUntil(copy.time.at, now, locale)
  return t(SYNC_NS, copy.key, { ...copy.params, 0: when })
}

/** The message for a refused sync request. Sync codes get sync wording and other codes get the shared wording. */
export function describeSyncError(t: TranslateFn, error: unknown): string | undefined {
  const own = Object.fromEntries(Object.entries(SYNC_ERROR_KEYS).map(([code, key]) => [code, t(SYNC_NS, key)]))
  return describeError(t, error, own)
}
