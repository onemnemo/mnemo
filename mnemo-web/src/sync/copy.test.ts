import { describe, expect, it } from "vitest"

import { SYNC_ERROR_KEYS } from "./copy"

// The codes Mnemo.Host/Sync refuses a request with. They are spelled out to make a new one fail here first.
// passphrase_required is left out because the attention panel answers it by asking for the passphrase.
const HOST_CODES = [
  "weak_passphrase",
  "wrong_passphrase",
  "library_exists",
  "no_library",
  "not_signed_in",
  "sign_in_in_progress",
  "already_connected",
  "other_instance",
  "nothing_to_resolve",
  "unsupported",
  "not_configured",
  "cloud_unavailable",
  "cloud_damaged",
  "confirm_required",
  "invalid_request",
  "databases_exist",
]

describe("sync refusal wording", () => {
  it.each(HOST_CODES)("words %s", (code) => {
    expect(SYNC_ERROR_KEYS[code]).toBeTruthy()
  })
})
