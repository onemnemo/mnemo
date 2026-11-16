import { describe, expect, it } from "vitest"

import { baseVersion } from "./highlights"
import { compareVersions, decideWhatsNew, SHOW_WHATS_NEW_KEY, WHATS_NEW_SEEN_VERSION_KEY, type LaunchInput } from "./launch"

function input(patch: Partial<LaunchInput> & { values?: Record<string, string | boolean> } = {}): LaunchInput {
  const { values, ...rest } = patch
  return {
    settings: {
      loaded: true,
      failed: false,
      values: { "Onboarding.Completed": true, [WHATS_NEW_SEEN_VERSION_KEY]: "0.8.2", ...values },
    },
    build: { version: "0.9.0+abc", runningChannel: "stable" },
    hasHighlights: true,
    freshInstall: false,
    betaNoticeDue: false,
    ...rest,
  }
}

describe("decideWhatsNew", () => {
  it("shows the dialog on the first launch after an update that has highlights", () => {
    expect(decideWhatsNew(input())).toBe("show")
  })

  it("waits for the settings and the updater", () => {
    expect(decideWhatsNew(input({ build: null }))).toBe("wait")
    expect(decideWhatsNew({ ...input(), settings: { loaded: false, failed: false, values: {} } })).toBe("wait")
    expect(decideWhatsNew({ ...input(), settings: { loaded: true, failed: true, values: {} } })).toBe("wait")
  })

  it("does nothing once the version has been seen", () => {
    expect(decideWhatsNew(input({ values: { [WHATS_NEW_SEEN_VERSION_KEY]: "0.9.0" } }))).toBe("skip")
  })

  it("takes a prerelease or build tag as the same release", () => {
    const build = { version: "0.9.0-beta.3+abc", runningChannel: "beta" as const }
    expect(decideWhatsNew(input({ build, values: { [WHATS_NEW_SEEN_VERSION_KEY]: "0.9.0" } }))).toBe("skip")
  })

  it("only records on a fresh install", () => {
    expect(decideWhatsNew(input({ freshInstall: true, values: { [WHATS_NEW_SEEN_VERSION_KEY]: "" } }))).toBe("record")
  })

  it("treats a finished profile with no marker as an update from before the setting", () => {
    const values = { [WHATS_NEW_SEEN_VERSION_KEY]: "" }
    expect(decideWhatsNew(input({ values }))).toBe("show")
  })

  it("never shows on a nightly build", () => {
    expect(decideWhatsNew(input({ build: { version: "0.9.0-nightly.4", runningChannel: "nightly" } }))).toBe("record")
  })

  it("defers to the beta notice without recording", () => {
    expect(decideWhatsNew(input({ betaNoticeDue: true }))).toBe("defer")
  })

  it("only records when the setting is off", () => {
    expect(decideWhatsNew(input({ values: { [SHOW_WHATS_NEW_KEY]: false } }))).toBe("record")
  })

  it("only records for a release with no highlights", () => {
    expect(decideWhatsNew(input({ hasHighlights: false }))).toBe("record")
  })
})

describe("a downgrade and a second upgrade", () => {
  it("does not repeat the dialog for a version already seen", () => {
    const older = { version: "0.8.1", runningChannel: "stable" as const }
    expect(decideWhatsNew(input({ build: older, values: { [WHATS_NEW_SEEN_VERSION_KEY]: "0.9.0" } }))).toBe("skip")
    expect(decideWhatsNew(input({ values: { [WHATS_NEW_SEEN_VERSION_KEY]: "0.9.0" } }))).toBe("skip")
  })

  it("compares numerically rather than as text", () => {
    expect(compareVersions("0.10.0", "0.9.0")).toBe(1)
    expect(compareVersions("0.9.0", "0.9.0")).toBe(0)
    expect(compareVersions("0.8.2", "0.9.0")).toBe(-1)
    expect(decideWhatsNew(input({ build: { version: "0.10.0", runningChannel: "stable" } }))).toBe("show")
  })
})

describe("baseVersion", () => {
  it("drops the prerelease tag and the build metadata", () => {
    expect(baseVersion("0.9.0-beta.2+3f9c")).toBe("0.9.0")
    expect(baseVersion("0.9.0")).toBe("0.9.0")
  })
})
