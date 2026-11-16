import changelog from "virtual:changelog"

import { findRelease, type ChangelogRelease } from "./changelog"

/** The bundled notes for a running build, or null when the changelog has no section for it. */
export function releaseNotesFor(version: string): ChangelogRelease | null {
  return findRelease(changelog, version)
}

/** The newest section the changelog has, for the developer preview. */
export function newestReleaseNotes(): ChangelogRelease | null {
  return changelog[0] ?? null
}
