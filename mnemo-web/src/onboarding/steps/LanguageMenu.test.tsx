// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useI18nStore } from "@/i18n/store"

import { LanguageMenu } from "./LanguageMenu"

const LANGUAGES = vi.hoisted(() => [
  { code: "en", name: "English", nativeName: "English" },
  { code: "nb", name: "Norwegian Bokmal", nativeName: "Norsk bokmål" },
  { code: "de", name: "German", nativeName: "Deutsch" },
])

vi.mock("@/i18n/api", () => ({
  fetchLanguages: () => Promise.resolve(LANGUAGES),
  fetchBundle: () => Promise.resolve({}),
}))

const putLanguage = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock("@/api/settings", () => ({ putLanguage }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(async () => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  putLanguage.mockClear()
  useI18nStore.setState({ language: "en", bundle: {}, ready: true })
  const client = new QueryClient()
  client.setQueryData(["i18n", "languages"], LANGUAGES)
  await act(async () => {
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <LanguageMenu container={null} />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function open() {
  const trigger = container.querySelector("button")!
  await act(async () => {
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  })
}

function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[role='menuitemradio']")]
}

describe("the welcome language menu", () => {
  it("names the current language on its button", async () => {
    expect(container.querySelector("button")?.textContent).toBe("English")
  })

  it("gives the button an accessible name with the field and the language", () => {
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("LangLabel English")
  })

  it("lists every language the host offers by its own name", async () => {
    await open()
    expect(rows().map((row) => row.textContent)).toEqual(["English", "Norsk bokmål", "Deutsch"])
    expect(rows()[0]!.getAttribute("aria-checked")).toBe("true")
  })

  it("switches the app language when one is picked", async () => {
    await open()
    await act(async () => {
      rows()[1]!.click()
    })
    expect(useI18nStore.getState().language).toBe("nb")
    expect(putLanguage).toHaveBeenCalledWith("nb")
    expect(container.querySelector("button")?.textContent).toBe("Norsk bokmål")
  })
})
