import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, readRepoText, resolves } from "@/i18n/test-bundle"

const PAGES = ["SyncPage.tsx", "SyncKit.tsx", "SyncPassphrase.tsx"]
  .map((file) => readRepoText("mnemo-web", "src", "settings", "components", "pages", file))
  .join("\n")
const PRESENTATION = readRepoText("mnemo-web", "src", "sync", "presentation.ts")
const COPY = readRepoText("mnemo-web", "src", "sync", "copy.ts")
const ACTIONS = readRepoText("mnemo-web", "src", "settings", "components", "pages", "SyncPage.tsx")

const DIRECT_KEYS = [...PAGES.matchAll(/t\("(Sync|Settings|Common|Errors)", "([A-Za-z0-9_.]+)"/g)].map(
  (match) => [match[1], match[2]] as const,
)

/** Every `key: "X"`, `title: "X"`, `one: "X"` and `many: "X"` the status mapping hands the page. */
const PRESENTATION_KEYS = [...PRESENTATION.matchAll(/\b(?:key|title|one|many): (?:[^"\n]*\? )?"([A-Za-z]+)"(?: : "([A-Za-z]+)")?/g)]
  .flatMap((match) => [match[1], match[2]])
  .filter((key): key is string => Boolean(key))
  // A counted sentence names its pair by the shared stem. The stem is not a key of its own.
  .filter((key) => key !== "BulkDeleteBody")
  // Pause cards name their title as the first argument of a helper.
  .concat([...PRESENTATION.matchAll(/conf\("([A-Za-z]+)"/g)].map((match) => match[1]))

/** Keys the regex above cannot see. These are the other half of each ternary and keys built from records. */
const DYNAMIC_SYNC_KEYS = [
  "StatusProblem",
  "StatusUnreachable",
  "SignInDeclined",
  "SignInTimedOut",
  "SignInScopeMissing",
  "SignInFailed",
  "PassphraseTooShort",
  "PassphraseMismatch",
  "PassphraseEmpty",
  "AddItemsOne",
  "AddItemsMany",
  "QuarantinedOne",
  "QuarantinedMany",
] as const

/** Sync keys are PascalCase. That keeps record values such as `initialFocus: "cancel"` out. */
function recordValues(source: string): string[] {
  return [...source.matchAll(/^\s+[a-z_A-Z]+: "([A-Z][A-Za-z]+)",$/gm)].map((match) => match[1])
}

const KEYS = [
  ...DIRECT_KEYS,
  ...PRESENTATION_KEYS.map((key) => ["Sync", key] as const),
  ...DYNAMIC_SYNC_KEYS.map((key) => ["Sync", key] as const),
  ...recordValues(COPY).map((key) => ["Sync", key] as const),
  ...recordValues(ACTIONS).map((key) => ["Sync", key] as const),
  ["Settings", "SyncCategoryTitle"] as const,
]

describe("Sync translations", () => {
  const bundle = mergedEnglishBundle()

  it("finds the page, status and button keys", () => {
    expect(KEYS.length).toBeGreaterThanOrEqual(70)
    expect(KEYS).toContainEqual(["Sync", "CloudDamagedBody"])
    expect(KEYS).toContainEqual(["Sync", "ForgotPassphrase"])
    expect(KEYS).toContainEqual(["Sync", "NothingToResolve"])
    expect(KEYS).toContainEqual(["Sync", "ReplaceTitle"])
    expect(KEYS).toContainEqual(["Sync", "AddItemsPassphrase"])
    expect(KEYS).toContainEqual(["Sync", "LibraryChangedTitle"])
    expect(KEYS).toContainEqual(["Sync", "TurnOffConfirmBody"])
    for (const key of ["CloudUnavailable", "ConfirmRequired", "InvalidRequest", "AlreadyConnected"])
      expect(KEYS).toContainEqual(["Sync", key])
  })

  it.each(KEYS)("resolves %s/%s", (namespace, key) => {
    expect(resolves(bundle, namespace, key), `${namespace}/${key} is missing from the merged bundle`).toBe(true)
  })

  it("keeps the forgotten passphrase wording honest about what is lost", () => {
    expect(bundle.Sync?.PassphraseWarning).toContain("Mnemo can’t recover a forgotten passphrase")
    expect(bundle.Sync?.ReplaceLibrary).toBe("Replace cloud library")
  })
})
