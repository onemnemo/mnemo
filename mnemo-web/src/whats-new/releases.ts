import changelog from "virtual:changelog"

import { findRelease, type ChangelogRelease } from "./changelog"

export function releaseNotesFor(version: string): ChangelogRelease | null {
  return findRelease(changelog, version)
}

export function newestReleaseNotes(): ChangelogRelease | null {
  return changelog[0] ?? null
}
