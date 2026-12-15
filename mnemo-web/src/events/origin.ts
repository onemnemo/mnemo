/** Header the host reads to learn which window made a request. Keep in sync with the host. */
export const ORIGIN_HEADER = "X-Mnemo-Origin"

function newOrigin(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === "function") return c.randomUUID()
  // Without crypto.randomUUID the id only has to differ between windows open at once.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

// One per page load. A second window or a reload gets a different origin.
const pageOrigin = newOrigin()

/** Sent with each request to let this window skip the echo of its own writes. */
export function getPageOrigin(): string {
  return pageOrigin
}

/** Whether every write folded into a library notice came from this window. */
export function isOwnBurst(notice: { origins?: readonly string[]; unknown?: boolean }): boolean {
  const origins = notice.origins ?? []
  return !notice.unknown && origins.length > 0 && origins.every(isOwnOrigin)
}

/** Whether a change notice came from this window. */
export function isOwnOrigin(origin: unknown): boolean {
  return typeof origin === "string" && origin === pageOrigin
}
