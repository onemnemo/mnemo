// @vitest-environment jsdom

/**
 * The Languages dialog: one tick list, written one change at a time from a list
 * the dialog holds itself, with dictionary files added and removed in place.
 */

import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import { ApiError } from "@/api/client"
import { useI18nStore } from "@/i18n/store"
import { proofingClient } from "@/notes/proofing/status"
import type { ProofingLanguage } from "@/notes/proofing/types"
import { useSettingsStore } from "@/settings/store"
import { toast } from "@/stores/toast"

import { ProofingLanguagesDialog } from "./ProofingLanguagesDialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const platform = vi.hoisted(() => ({ current: "windows" }))
vi.mock("@/lib/platform", () => ({ windowPlatform: () => platform.current }))

function language(id: string, name: string, region: string, over: Partial<ProofingLanguage> = {}): ProofingLanguage {
  return {
    id,
    name,
    region,
    state: "ready",
    source: "bundled",
    removable: false,
    revision: "1",
    ...over,
  }
}

const CATALOG = [
  language("en-US", "English", "United States"),
  language("es-ES", "Spanish", "Spain"),
  language("de-DE", "German", "Germany", { source: "system" }),
  language("nb-NO", "Norwegian Bokmål", "Norway", { source: "imported", removable: true }),
]

const BUNDLE = {
  Common: { Close: "Close", Error: "Something went wrong" },
  Settings: {
    ProofingLanguagesTitle: "Languages",
    ProofingLanguagesSearch: "Search languages",
    ProofingLanguagesNoMatchFormat: "No language matches “{0}”.",
    ProofingLanguagesAddFile: "Add dictionary file",
    ProofingLanguagesWindowsSettings: "Windows language settings",
    ProofingLanguageRemoveFormat: "Remove {0}",
    ProofingLanguageRemovedFormat: "Removed {0}.",
    ProofingDictionaryUnreadable: "That file is not a dictionary Mnemo can read.",
    ProofingDictionaryExists: "Mnemo already has a dictionary for that language.",
    ProofingDictionaryTooLarge: "That file is too large.",
  },
}

let container: HTMLElement
let root: Root
let setValue: Mock<(key: string, value: unknown) => Promise<void>>

beforeEach(() => {
  platform.current = "windows"
  useI18nStore.setState({ bundle: BUNDLE, ready: true, language: "en" })
  setValue = vi.fn<(key: string, value: unknown) => Promise<void>>(() => Promise.resolve())
  useSettingsStore.setState({ setValue })
  vi.spyOn(toast, "warning").mockReturnValue("id")
  vi.spyOn(toast, "info").mockReturnValue("id")
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

function render(active: string[] = ["es-ES"]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <ProofingLanguagesDialog onClose={() => {}} languages={CATALOG} active={active} />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
}

async function settle() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
  })
}

const dialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement
const rows = () => [...dialog().querySelectorAll('[role="listitem"]')] as HTMLElement[]
const names = () => rows().map((row) => row.textContent)
const box = (label: string) => dialog().querySelector(`[role="checkbox"][aria-label="${label}"]`) as HTMLElement

function type(value: string) {
  const input = dialog().querySelector("input[aria-label='Search languages']") as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

describe("the list", () => {
  it("puts the active language first and the rest by name", () => {
    render()
    expect(names()).toEqual(["Spanish", "English", "German", "Norwegian Bokmål"])
  })

  it("ticks the active languages", () => {
    render(["es-ES", "en-US"])
    expect(box("Spanish").getAttribute("aria-checked")).toBe("true")
    expect(box("English").getAttribute("aria-checked")).toBe("true")
    expect(box("German").getAttribute("aria-checked")).toBe("false")
  })

  it("searches the names without regard to case or accents", () => {
    render()
    type("SPAN")
    expect(names()).toEqual(["Spanish"])
    type("BOKMAL")
    expect(names()).toEqual(["Norwegian Bokmål"])
  })

  it("says so when nothing matches", () => {
    render()
    type("klingon")
    expect(rows()).toHaveLength(0)
    expect(dialog().textContent).toContain("No language matches “klingon”.")
  })
})

describe("ticking", () => {
  it("adds a language to the end of the stored list", async () => {
    render(["es-ES"])
    act(() => box("English").click())
    await settle()
    expect(setValue).toHaveBeenCalledWith("Proofing.Languages", ["es-ES", "en-US"])
  })

  it("allows unticking the last language", async () => {
    render(["es-ES"])
    act(() => box("Spanish").click())
    await settle()
    expect(setValue).toHaveBeenCalledWith("Proofing.Languages", [])
  })

  it("ticks on a click anywhere on the row", async () => {
    render(["es-ES"])
    act(() => rows()[1].click())
    await settle()
    expect(setValue).toHaveBeenCalledWith("Proofing.Languages", ["es-ES", "en-US"])
  })

  it("sends quick ticks one at a time, each carrying everything ticked so far", async () => {
    const release: Array<() => void> = []
    setValue.mockImplementation(() => new Promise<void>((resolve) => release.push(resolve)))
    render(["es-ES"])

    act(() => box("English").click())
    act(() => box("German").click())
    await settle()
    expect(setValue).toHaveBeenCalledTimes(1)
    expect(box("German").getAttribute("aria-checked")).toBe("true")

    release[0]()
    await settle()
    expect(setValue).toHaveBeenCalledTimes(2)
    expect(setValue).toHaveBeenLastCalledWith("Proofing.Languages", ["es-ES", "en-US", "de-DE"])
    release[1]()
    await settle()
  })

  it("keeps a row where it is when it is ticked", async () => {
    render(["es-ES"])
    act(() => box("German").click())
    await settle()
    expect(names()).toEqual(["Spanish", "English", "German", "Norwegian Bokmål"])
  })
})

describe("removing an imported dictionary", () => {
  it("shows the icon on imported rows only", () => {
    render()
    expect(dialog().querySelector('[aria-label="Remove Norwegian Bokmål"]')).not.toBeNull()
    expect(dialog().querySelectorAll('[aria-label^="Remove "]')).toHaveLength(1)
  })

  it("removes at once and says so", async () => {
    const remove = vi.spyOn(proofingClient, "removeDictionary").mockResolvedValue()
    render(["es-ES", "nb-NO"])
    act(() => (dialog().querySelector('[aria-label="Remove Norwegian Bokmål"]') as HTMLElement).click())
    await settle()
    expect(remove).toHaveBeenCalledWith("nb-NO")
    expect(toast.info).toHaveBeenCalledWith("Removed Norwegian Bokmål.")
    expect(setValue).not.toHaveBeenCalled()
  })

  it("raises a toast when the removal fails", async () => {
    vi.spyOn(proofingClient, "removeDictionary").mockRejectedValue(new Error("no"))
    render()
    act(() => (dialog().querySelector('[aria-label="Remove Norwegian Bokmål"]') as HTMLElement).click())
    await settle()
    expect(toast.warning).toHaveBeenCalledWith("Something went wrong")
  })
})

describe("adding a dictionary file", () => {
  const file = (name: string) => new File(["x"], name)

  function pick(files: File[]) {
    const input = dialog().querySelector("input[type='file']") as HTMLInputElement
    Object.defineProperty(input, "files", { value: files, configurable: true })
    act(() => {
      input.dispatchEvent(new Event("change", { bubbles: true }))
    })
  }

  it("sends the pair", async () => {
    const add = vi.spyOn(proofingClient, "importDictionary").mockResolvedValue(CATALOG[3])
    render()
    pick([file("nb_NO.aff"), file("nb_NO.dic")])
    await settle()
    expect(add).toHaveBeenCalledTimes(1)
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it("refuses a pick that is not one .aff and one .dic", () => {
    const add = vi.spyOn(proofingClient, "importDictionary")
    render()
    pick([file("nb_NO.dic")])
    expect(add).not.toHaveBeenCalled()
    expect(toast.warning).toHaveBeenCalledWith("That file is not a dictionary Mnemo can read.")
  })

  it("toasts the host's refusal of an unreadable file", async () => {
    vi.spyOn(proofingClient, "importDictionary").mockRejectedValue(
      new ApiError("bad", 400, "proofing_dictionary_unreadable"),
    )
    render()
    pick([file("a.aff"), file("a.dic")])
    await settle()
    expect(toast.warning).toHaveBeenCalledWith("That file is not a dictionary Mnemo can read.")
  })

  it("toasts the host's refusal of a language that already has one", async () => {
    vi.spyOn(proofingClient, "importDictionary").mockRejectedValue(
      new ApiError("exists", 409, "proofing_dictionary_exists"),
    )
    render()
    pick([file("en_US.aff"), file("en_US.dic")])
    await settle()
    expect(toast.warning).toHaveBeenCalledWith("Mnemo already has a dictionary for that language.")
  })

  it("toasts the host's refusal of a file that is too large", async () => {
    vi.spyOn(proofingClient, "importDictionary").mockRejectedValue(
      new ApiError("big", 413, "proofing_dictionary_too_large"),
    )
    render()
    pick([file("a.aff"), file("a.dic")])
    await settle()
    expect(toast.warning).toHaveBeenCalledWith("That file is too large.")
  })

  it("keeps the imported language in a write that was already waiting", async () => {
    vi.spyOn(proofingClient, "importDictionary").mockResolvedValue(CATALOG[3])
    const release: Array<() => void> = []
    setValue.mockImplementation(() => new Promise<void>((resolve) => release.push(resolve)))
    render(["es-ES"])

    act(() => box("English").click())
    pick([file("nb_NO.aff"), file("nb_NO.dic")])
    act(() => box("German").click())
    await settle()
    release[0]()
    await settle()
    release[1]()
    await settle()

    expect(setValue).toHaveBeenLastCalledWith("Proofing.Languages", ["es-ES", "en-US", "de-DE", "nb-NO"])
  })
})

describe("the footer", () => {
  it("offers Windows language settings on Windows", () => {
    render()
    expect(dialog().textContent).toContain("Windows language settings")
  })

  it("leaves it out elsewhere", () => {
    platform.current = "mac"
    render()
    expect(dialog().textContent).not.toContain("Windows language settings")
    expect(dialog().textContent).toContain("Add dictionary file")
  })

  it("asks the host to open the system settings", async () => {
    const open = vi.spyOn(proofingClient, "openLanguageSettings").mockResolvedValue()
    render()
    const button = [...dialog().querySelectorAll("button")].find((b) => b.textContent === "Windows language settings")!
    act(() => button.click())
    await settle()
    expect(open).toHaveBeenCalled()
  })
})
