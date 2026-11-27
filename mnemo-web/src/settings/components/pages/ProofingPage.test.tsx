// @vitest-environment jsdom

/**
 * What the spelling page shows: three rows, and a dialog behind each of the
 * last two. The language row names the active set, never describes it.
 *
 * Mounted under StrictMode, which is how the app runs.
 */

import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useI18nStore } from "@/i18n/store"
import type { PersonalWord, ProofingLanguage, ProofingStatus } from "@/notes/proofing/types"

import { ProofingPage } from "./ProofingPage"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function language(id: string, name: string, region: string, state: ProofingLanguage["state"] = "ready"): ProofingLanguage {
  return {
    id,
    name,
    region,
    state,
    source: "bundled",
    removable: false,
    revision: "1",
  }
}

const CATALOG: ProofingLanguage[] = [
  language("en-US", "English", "United States"),
  language("es-ES", "Spanish", "Spain", "loading"),
  language("nb-NO", "Norwegian Bokmål", "Norway"),
]

/**
 * The English strings these assertions read. Spelled out rather than loaded from
 * the shipped bundle, which reaches the repository through `import.meta.url` and
 * so cannot be read from a jsdom file. That the keys exist at all is the i18n
 * test's job; this one is about which of them the page reaches for.
 */
const BUNDLE = {
  Common: { Close: "Close", Error: "Something went wrong" },
  Settings: {
    ProofingEnable: "Spell check",
    ProofingEnableDescription: "Check spelling as you write.",
    ProofingLanguagesTitle: "Languages",
    ProofingLanguagesNone: "None",
    ProofingLanguagesChange: "Change",
    ProofingLanguagesSearch: "Search languages",
    ProofingLanguagesAddFile: "Add dictionary file",
    ProofingLanguagesWindowsSettings: "Windows language settings",
    ProofingWordsTitle: "Your words",
    ProofingPersonalTitle: "Your dictionary",
    ProofingPersonalCount_one: "{count} word",
    ProofingPersonalCount_other: "{count} words",
    ProofingPersonalManage: "Manage",
  },
}

const mocks = vi.hoisted(() => ({
  status: undefined as unknown,
  words: [] as unknown[],
}))

// The status is the host's answer, not a setting the page can compute, so it is
// handed in rather than fetched. Everything else in the module stays real,
// including the invalidation, which is why the tree still needs a query client.
vi.mock("@/notes/proofing/status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/notes/proofing/status")>()),
  useProofingStatus: () => ({ data: mocks.status }),
  useProofingPersonalWords: () => ({ data: { words: mocks.words } }),
}))

function status(active: string[]): ProofingStatus {
  return { enabled: true, active, languages: CATALOG, personalWordCount: mocks.words.length }
}

function word(text: string, languageId: string | null = null): PersonalWord {
  return { word: text, language: languageId, addedAt: "2026-01-01" }
}

let container: HTMLElement
let root: Root

beforeEach(() => {
  useI18nStore.setState({ bundle: BUNDLE, ready: true, language: "en" })
  mocks.status = status([])
  mocks.words = []
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <ProofingPage />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
}

function textOf(node: ParentNode): string {
  return node.textContent ?? ""
}

function buttonSaying(scope: ParentNode, label: string): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll("button")].find((button) => button.textContent?.trim() === label)
}

function rowOf(label: string): HTMLElement {
  const title = [...container.querySelectorAll("div")].find((node) => node.children.length === 0 && node.textContent === label)
  return title!.parentElement!.parentElement!
}

describe("the spelling page", () => {
  it("has the three rows and nothing else", () => {
    render()
    const titles = [...container.querySelectorAll("div.font-\\[550\\]")].map((node) => node.textContent)
    expect(titles).toEqual(["Spell check", "Languages", "Your words"])
    expect(container.querySelectorAll("h2")).toHaveLength(0)
  })

  it("names the active languages in order", () => {
    mocks.status = status(["es-ES", "en-US"])
    render()
    expect(textOf(rowOf("Languages"))).toContain("Spanish, English")
  })

  it("says None when nothing is active", () => {
    render()
    expect(textOf(rowOf("Languages"))).toContain("None")
  })

  it("adds the region only where two active languages share a name", () => {
    mocks.status = {
      ...status(["en-US", "en-GB"]),
      languages: [...CATALOG, language("en-GB", "English", "United Kingdom")],
    }
    render()
    expect(textOf(rowOf("Languages"))).toContain("English (United States), English (United Kingdom)")
  })

  it("leaves the region off when the other listed language is not active", () => {
    mocks.status = {
      ...status(["en-US"]),
      languages: [...CATALOG, language("en-GB", "English", "United Kingdom")],
    }
    render()
    expect(textOf(rowOf("Languages"))).toContain("English")
    expect(textOf(rowOf("Languages"))).not.toContain("United States")
  })

  it("counts the words with the one and many forms", () => {
    mocks.words = [word("mnemo")]
    render()
    expect(textOf(rowOf("Your words"))).toContain("1 word")
    expect(textOf(rowOf("Your words"))).not.toContain("1 words")

    act(() => root.unmount())
    root = createRoot(container)
    mocks.words = [word("mnemo"), word("sillage", "en")]
    render()
    expect(textOf(rowOf("Your words"))).toContain("2 words")
  })

  it("shows no badge, order controls or row menus", () => {
    mocks.status = status(["en-US", "es-ES"])
    render()
    expect(container.querySelectorAll("[aria-label^='Options for']")).toHaveLength(0)
    expect(textOf(container)).not.toContain("Preparing")
  })
})

describe("the dialogs", () => {
  it("opens the languages dialog on Change and not before", () => {
    mocks.status = status(["en-US"])
    render()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => buttonSaying(container, "Change")?.click())

    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(textOf(dialog!)).toContain("English")
    expect(textOf(dialog!)).toContain("Add dictionary file")
  })

  it("opens the words dialog on Manage", () => {
    render()
    act(() => buttonSaying(container, "Manage")?.click())
    expect(textOf(document.body.querySelector('[role="dialog"]')!)).toContain("Your dictionary")
  })
})
