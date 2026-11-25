import { describe, expect, it } from "vitest"

import { readRepoText } from "@/i18n/test-bundle"

import { findRelease, parseChangelog } from "./changelog"

const SAMPLE = `# Changelog

## Unreleased

### Removed

- **Soma.** The assistant has been removed.

## 0.9.0

Mnemo 0.9.0 is a big one.

### Fixed

- **Notes.** A fix that
  wraps onto a second line.
- Plain entry with \`code\` and a [link](https://example.com/page).

### Added

- **Import and export.** Many files at once.

### Removed

- **Old thing.** Gone.

### Upgrading

- Back up first.

## 0.8.2

### Changed

- **Images.** Stored once.
`

describe("parseChangelog", () => {
  const releases = parseChangelog(SAMPLE)

  it("skips the unreleased section and keeps the order of the file", () => {
    expect(releases.map((r) => r.version)).toEqual(["0.9.0", "0.8.2"])
  })

  it("maps headings to groups in reading order and keeps the others under their own name", () => {
    expect(releases[0]!.groups.map((g) => g.kind)).toEqual(["other", "new", "fixed", "removed"])
    expect(releases[1]!.groups.map((g) => g.kind)).toEqual(["improved"])
  })

  it("splits the bold area from the text and drops its full stop", () => {
    expect(releases[0]!.groups[1]!.items).toEqual([{ area: "Import and export", text: "Many files at once." }])
  })

  it("joins wrapped lines and flattens inline markdown", () => {
    expect(releases[0]!.groups[2]!.items).toEqual([
      { area: "Notes", text: "A fix that wraps onto a second line." },
      { area: null, text: "Plain entry with code and a link." },
    ])
  })

  it("keeps the lead paragraph as the summary", () => {
    expect(releases[0]!.summary).toBe("Mnemo 0.9.0 is a big one.")
    expect(releases[1]!.summary).toBeNull()
  })

  it("keeps a group that is not a standard one, with its heading and entries", () => {
    const other = releases[0]!.groups[0]!
    expect(other.heading).toBe("Upgrading")
    expect(other.items).toEqual([{ area: null, text: "Back up first." }])
  })

  it("keeps prose written under a heading", () => {
    const [release] = parseChangelog("## 1.0.0\n\n### Upgrading from 0.6.x\n\nDownload it directly.\n\n### Added\n\n- One.\n")
    expect(release!.groups[0]!.heading).toBe("Upgrading from 0.6.x")
    expect(release!.groups[0]!.paragraphs).toEqual(["Download it directly."])
  })

  it("reads CRLF files the same way", () => {
    expect(parseChangelog(SAMPLE.replace(/\n/g, "\r\n"))).toEqual(releases)
  })

  it("reads a heading for every section of the repository's own changelog", () => {
    const text = readRepoText("CHANGELOG.md")
    const headings = text.split(/\r?\n/).filter((line) => line.startsWith("## "))
    for (const line of headings) expect(line, line).toMatch(/^## (Unreleased|\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?)\s*$/)
    expect(parseChangelog(text)).toHaveLength(headings.filter((line) => !line.includes("Unreleased")).length)
  })

  it("keeps the 0.8.2 lead and the 0.8.1 upgrade notes", () => {
    const real = parseChangelog(readRepoText("CHANGELOG.md"))
    expect(real.find((r) => r.version === "0.8.2")!.summary).toContain("back up your data folder")
    expect(real.find((r) => r.version === "0.8.1")!.groups.some((g) => g.heading?.startsWith("Upgrading"))).toBe(true)
  })

  it("reads the repository's own changelog", () => {
    const real = parseChangelog(readRepoText("CHANGELOG.md"))
    const latest = real[0]!
    expect(latest.version).toMatch(/^\d+\.\d+\.\d+/)
    expect(latest.groups.length).toBeGreaterThan(0)
    for (const group of latest.groups) for (const item of group.items) expect(item.text.length).toBeGreaterThan(0)
  })
})

describe("findRelease", () => {
  const releases = parseChangelog(SAMPLE)

  it("matches the exact version", () => {
    expect(findRelease(releases, "0.8.2")?.version).toBe("0.8.2")
  })

  it("ignores build metadata", () => {
    expect(findRelease(releases, "0.9.0+3f9c1a2")?.version).toBe("0.9.0")
  })

  it("reads a prerelease build's finished section", () => {
    expect(findRelease(releases, "0.9.0-beta.2+abc")?.version).toBe("0.9.0")
  })

  it("is null when no section exists", () => {
    expect(findRelease(releases, "1.0.0")).toBeNull()
  })
})
