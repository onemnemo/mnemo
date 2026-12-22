// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest"

vi.mock("@/i18n/api", () => ({ fetchBundle: async () => ({}) }))
vi.mock("@/api/settings", () => ({ putLanguage: async () => {} }))

import { useI18nStore } from "./store"

afterEach(() => {
  document.documentElement.lang = "en"
})

it("marks the document with the language, on load and on a change", async () => {
  await useI18nStore.getState().load("ja")
  expect(document.documentElement.lang).toBe("ja")
  await useI18nStore.getState().setLanguage("de")
  expect(document.documentElement.lang).toBe("de")
})
