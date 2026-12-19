// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { beforeAll, describe, expect, it, vi } from "vitest"

import type { EmojiEntry, EmojiIndex } from "@/emoji/types"

import { EmojiPicker } from "./EmojiPicker"

const entries: EmojiEntry[] = Array.from({ length: 60 }, (_, i) => ({
  char: String.fromCodePoint(0x1f600 + i),
  name: `face ${String(i)}`,
  keywords: [],
  categories: ["people"],
}))

const index: EmojiIndex = {
  all: entries,
  byCategory: new Map([["people", entries]]),
  byChar: new Map(entries.map((entry) => [entry.char, entry])),
}

vi.mock("@/emoji/dataset", () => ({ loadEmojiIndex: () => Promise.resolve(index) }))
vi.mock("@/emoji/recent", () => ({ readRecentEmoji: () => [], rememberEmoji: () => [] }))
vi.mock("@/emoji/warm", () => ({ EMOJI_GLYPH_PX: 17, warmEmojiGlyphs: () => {} }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeAll(() => {
  // Never reports an intersection, so every chunk stays a placeholder.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  )
})

describe("EmojiPicker", () => {
  it("holds each unbuilt chunk at the height of its rows", async () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    // The index resolves in a microtask, so an async act lets the sections render.
    await act(async () => {
      root.render(<EmojiPicker value={null} onSelect={() => {}} onClear={() => {}} />)
      await Promise.resolve()
    })

    const scroll = container.querySelector("[data-emoji-scroll]")
    const heights = [...(scroll?.querySelectorAll<HTMLElement>("[style*='height']") ?? [])].map((el) => el.style.height)

    // 48 emoji make six rows of eight, and the last 12 make two. Each row is 34 px less the 2 px gap.
    expect(heights).toEqual(["202px", "66px"])
    act(() => root.unmount())
    container.remove()
  })
})
