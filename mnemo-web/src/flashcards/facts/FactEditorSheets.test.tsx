// @vitest-environment jsdom

import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { toast } from "@/stores/toast"

import { useCardEditor } from "../editor/store"
import { FactEditorOverlay } from "./FactEditorOverlay"

beforeAll(async () => {
  await import("./FactEditor")
}, 30000)

const mocks = vi.hoisted(() => ({
  saveFact: vi.fn(async () => ({})),
  refresh: vi.fn(),
  factError: false,
}))

const vocabularyType = {
  id: "vocabulary",
  name: "Vocabulary",
  isBuiltIn: true,
  fields: [
    { id: "word", name: "Word", hint: null },
    { id: "meaning", name: "Meaning", hint: null },
    { id: "example", name: "Example", hint: null },
  ],
  sortFieldId: "word",
  layouts: [
    { id: "recognition", name: "Recognition", front: "{{Word}}", back: "{{Meaning}}", requires: null },
    { id: "recall", name: "Recall", front: "{{Meaning}}", back: "{{Word}}", requires: null },
    { id: "in-context", name: "In context", front: "{{Example}}", back: "{{Word}}", requires: "example" },
  ],
  generator: null,
  generateFrom: null,
  createdAt: "2026-01-01T00:00:00+00:00",
  updatedAt: "2026-01-01T00:00:00+00:00",
}

vi.mock("../api", () => ({
  useDecksQuery: () => ({ data: [{ id: "d1", name: "Deck 1", folderId: null }] }),
  useFoldersQuery: () => ({ data: [] }),
}))

vi.mock("./api", () => ({
  useCardTypesQuery: () => ({ data: [{ type: vocabularyType, factCount: 0 }] }),
  useFactForCardQuery: () => ({ data: undefined, isError: mocks.factError }),
  useRefreshAfterFactWrite: () => mocks.refresh,
  saveFact: mocks.saveFact,
}))

vi.mock("../editor/assets", () => ({ uploadCardAsset: vi.fn() }))
vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(" ")}` : key,
}))
vi.mock("@/stores/dialog", () => ({ dialog: { confirm: vi.fn(async () => false) } }))
vi.mock("@/stores/toast", () => ({ toast: { warning: vi.fn(), info: vi.fn(), success: vi.fn() } }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  useCardEditor.setState({ target: null })
  mocks.factError = false
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(node: ReactNode): void {
  act(() => root.render(<StrictMode>{node}</StrictMode>))
}

async function settle(): Promise<void> {
  await act(async () => {
    await import("./FactEditor")
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function openAdd(): void {
  act(() => useCardEditor.getState().openAdd("d1"))
  mount(<FactEditorOverlay />)
}

const fields = () => [...document.querySelectorAll<HTMLTextAreaElement>("textarea[aria-label]")]
const footer = () => document.querySelector<HTMLElement>("div.border-t")!
const tagInput = () => document.querySelector<HTMLInputElement>('input[aria-label="TagAddPlaceholder"]')!

function typeInto(el: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  act(() => {
    setter?.call(el, value)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

describe("Escape", () => {
  it("keeps the card open when Escape drops a text conversion", async () => {
    openAdd()
    await settle()
    const escape = (isComposing: boolean) =>
      act(() => {
        fields()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing, bubbles: true, cancelable: true }))
      })

    escape(true)
    await settle()
    expect(fields()).not.toHaveLength(0)

    escape(false)
    await settle()
    expect(fields()).toHaveLength(0)
  })
})

describe("the footer counts", () => {
  it("says what the form saves as, and shows no added count before anything was added", async () => {
    openAdd()
    await settle()

    expect(footer().textContent).not.toContain("FactSavesAs")
    expect(footer().textContent).not.toContain("CardEditorAdded")

    typeInto(fields()[0], "Haus")
    expect(footer().textContent).not.toContain("FactSavesAs")
    typeInto(fields()[1], "house")
    expect(footer().textContent).toContain("FactSavesAs 2")
  })

  it("adds a separate added count with a check once a card was added", async () => {
    openAdd()
    await settle()
    typeInto(fields()[0], "Haus")
    typeInto(fields()[1], "house")

    act(() => {
      fields()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }))
    })
    await settle()

    expect(mocks.saveFact).toHaveBeenCalledTimes(1)
    expect(footer().textContent).toContain("CardEditorAdded 1")
    expect(footer().textContent).not.toContain("FactSavesAs")
    expect(footer().querySelector("svg")).not.toBeNull()
  })
})

describe("a field a card is waiting on", () => {
  it("shows a short note until the field has text", async () => {
    openAdd()
    await settle()

    typeInto(fields()[0], "Haus")
    typeInto(fields()[1], "house")
    const sheet = fields()[2].parentElement!
    expect(sheet.textContent).toContain("FactSavesAs 1")
    expect(sheet.textContent).not.toContain("FieldOptional")
    expect(fields()[0].parentElement!.textContent).not.toContain("FactSavesAs")

    typeInto(fields()[2], "Das Haus ist alt.")
    expect(sheet.textContent).not.toContain("FactSavesAs")
    expect(footer().textContent).toContain("FactSavesAs 3")
  })
})

describe("tags", () => {
  it("makes a pill on Enter and takes the last one off on Backspace in an empty field", async () => {
    openAdd()
    await settle()

    typeInto(tagInput(), "biology")
    act(() => {
      tagInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    expect(container.ownerDocument.body.textContent).toContain("biology")
    expect(document.querySelector('button[aria-label="Remove biology"]')).not.toBeNull()

    act(() => {
      tagInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }))
    })
    expect(document.querySelector('button[aria-label="Remove biology"]')).toBeNull()
  })

  it("marks a typed tag so Escape clears it before the editor closes", async () => {
    openAdd()
    await settle()

    expect(tagInput().hasAttribute("data-inline-editor")).toBe(false)
    typeInto(tagInput(), "bio")
    expect(tagInput().hasAttribute("data-inline-editor")).toBe(true)

    act(() => tagInput().focus())
    const escape = () => act(() => void tagInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })))
    escape()
    expect(tagInput().value).toBe("")
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it("saves with the typed tag when Ctrl+Enter is pressed in the tag field", async () => {
    openAdd()
    await settle()
    typeInto(fields()[0], "Haus")
    typeInto(fields()[1], "house")

    typeInto(tagInput(), "bio")
    vi.useFakeTimers()
    act(() => {
      tagInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }))
    })
    act(() => void vi.runAllTimers())
    vi.useRealTimers()
    await settle()

    expect(mocks.saveFact).toHaveBeenCalledTimes(1)
    expect((mocks.saveFact.mock.calls[0] as unknown[])[0]).toMatchObject({ tags: ["bio"] })
  })

  it("lets Ctrl+Enter through to the save when the tag field is empty", async () => {
    openAdd()
    await settle()
    typeInto(fields()[0], "Haus")
    typeInto(fields()[1], "house")

    act(() => {
      tagInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }))
    })
    await settle()

    expect(mocks.saveFact).toHaveBeenCalledTimes(1)
  })
})

describe("opening", () => {
  it("puts the caret in the first field", async () => {
    openAdd()
    await settle()
    expect(document.activeElement).toBe(fields()[0])
  })
})

describe("a card that cannot be loaded", () => {
  it("says so and closes instead of closing without a word", async () => {
    mocks.factError = true
    act(() => useCardEditor.getState().openEdit("d1", "c1"))
    mount(<FactEditorOverlay />)
    await settle()
    expect(toast.warning).toHaveBeenCalledTimes(1)
    expect(toast.warning).toHaveBeenCalledWith("CardEditorLoadErrorMessage")
    expect(useCardEditor.getState().target).toBeNull()
  })
})
