// Also imported by vite.config.ts, which cannot resolve the "@" alias, so keep this file free of it.

export type ChangeKind = "new" | "improved" | "fixed" | "removed" | "security" | "other"

export interface ChangeItem {
  /** The bold lead the changelog puts on an entry, without its full stop. */
  area: string | null
  text: string
}

export interface ChangeGroup {
  kind: ChangeKind
  /** The changelog's own heading, set for a group that is not one of the standard kinds. */
  heading: string | null
  /** Paragraphs written under the heading rather than as entries. */
  paragraphs: string[]
  items: ChangeItem[]
}

export interface ChangelogRelease {
  version: string
  /** The paragraph between the version heading and the first group. */
  summary: string | null
  groups: ChangeGroup[]
}

const KIND_BY_HEADING: Record<string, ChangeKind> = {
  added: "new",
  changed: "improved",
  fixed: "fixed",
  removed: "removed",
  security: "security",
}

// Sections with their own heading, such as upgrade notes, read first.
const KIND_ORDER: ChangeKind[] = ["other", "new", "improved", "fixed", "removed", "security"]

const AREA_PREFIX = /^\*\*(.+?)\.?\*\*\.?\s*/

function plain(markdown: string): string {
  return markdown
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
}

function toItem(raw: string): ChangeItem {
  const match = AREA_PREFIX.exec(raw)
  if (!match) return { area: null, text: plain(raw) }
  return { area: plain(match[1]!), text: plain(raw.slice(match[0].length)) }
}

/**
 * Reads the `## <version>` sections of CHANGELOG.md. The Unreleased section is left out. Added,
 * Changed, Fixed, Removed and Security map to the standard groups, and any other `###` heading is
 * kept under its own name.
 */
export function parseChangelog(markdown: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = []
  let release: ChangelogRelease | null = null
  let group: ChangeGroup | null = null
  let entry: string[] | null = null
  let paragraph: string[] | null = null

  const flush = () => {
    if (entry && group) group.items.push(toItem(entry.join(" ")))
    if (paragraph && release) {
      const text = plain(paragraph.join(" "))
      if (group) group.paragraphs.push(text)
      else release.summary = release.summary ? `${release.summary} ${text}` : text
    }
    entry = null
    paragraph = null
  }

  for (const line of markdown.split(/\r?\n/)) {
    const version = /^## (\S+)\s*$/.exec(line)
    if (version) {
      flush()
      group = null
      release = version[1]!.toLowerCase() === "unreleased" ? null : { version: version[1]!, summary: null, groups: [] }
      if (release) releases.push(release)
      continue
    }
    if (!release) continue

    const heading = /^### (.+?)\s*$/.exec(line)
    if (heading) {
      flush()
      const title = heading[1]!
      const kind = KIND_BY_HEADING[title.toLowerCase()]
      group = { kind: kind ?? "other", heading: kind ? null : plain(title), paragraphs: [], items: [] }
      release.groups.push(group)
      continue
    }

    if (line.startsWith("- ")) {
      flush()
      entry = [line.slice(2)]
    } else if (line.trim() === "") {
      flush()
    } else if (entry) {
      entry.push(line.trim())
    } else {
      paragraph = [...(paragraph ?? []), line.trim()]
    }
  }
  flush()

  for (const r of releases) {
    r.groups = r.groups
      .filter((g) => g.items.length > 0 || g.paragraphs.length > 0)
      .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
  }
  return releases
}

/**
 * The section for a running build. Build metadata is ignored, and a build with a prerelease tag
 * without a section of its own reads the finished release's, as the release workflow does.
 */
export function findRelease(releases: ChangelogRelease[], version: string): ChangelogRelease | null {
  const bare = version.split("+")[0]!
  const base = baseVersion(version)
  return releases.find((r) => r.version === bare) ?? releases.find((r) => r.version === base) ?? null
}

/** `0.9.0-beta.2+abc` as `0.9.0`: what a release is called whatever build of it is running. */
export function baseVersion(version: string): string {
  return version.split("+")[0]!.split("-")[0]!
}
