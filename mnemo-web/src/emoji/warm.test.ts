// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { warmEmojiGlyphs, warmState } from "./warm"

describe("warmEmojiGlyphs", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    warmState.reset()
  })

  afterEach(() => {
    warmState.reset()
    vi.useRealTimers()
  })

  it("puts the latest call first without repeating a queued emoji", () => {
    warmEmojiGlyphs(["a", "b", "c"])
    warmEmojiGlyphs(["d", "b"])

    expect(warmState.pending()).toEqual(["d", "b", "a", "c"])
  })

  it("skips emoji it has already laid out", () => {
    warmEmojiGlyphs(["a", "b"])
    vi.runAllTimers()

    warmEmojiGlyphs(["a", "b", "c"])

    expect(warmState.pending()).toEqual(["c"])
  })

  it("drains the queue, clears its element and stops scheduling", () => {
    warmEmojiGlyphs(Array.from({ length: 50 }, (_, i) => String.fromCodePoint(0x1f600 + i)))
    vi.runAllTimers()

    expect(warmState.pending()).toEqual([])
    expect(warmState.hostText()).toBe("")
    expect(vi.getTimerCount()).toBe(0)
  })
})
