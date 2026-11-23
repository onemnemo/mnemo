import { describe, expect, it } from "vitest"

import type { CardViewDto } from "@/api/types"

import { backCell, backPreview, dueLabel, frontPreview, introductionDay, introductionText, oneLine, typeMarker } from "./cards"

describe("frontPreview", () => {
  it("masks a cloze deletion", () => {
    expect(frontPreview("The {{c1::mitochondria}} is the powerhouse")).toBe(
      "The […] is the powerhouse",
    )
  })

  it("reads inline maths out flat rather than leaving the delimiters", () => {
    expect(frontPreview("The ratio is $\\frac{RT}{zF}$")).toBe("The ratio is RT/zF")
  })

  it("collapses whitespace runs to a single space", () => {
    expect(frontPreview("line one\n\nline two")).toBe("line one line two")
  })
})

describe("oneLine", () => {
  it("leaves ordinary text untouched", () => {
    expect(oneLine("plain text")).toBe("plain text")
  })

  it("collapses every whitespace run, including newlines, to one space", () => {
    expect(oneLine("a\n\n  b\tc")).toBe("a b c")
  })
})

describe("frontPreview with maths", () => {
  it("reads a subscripted formula the way it is said, not as LaTeX source", () => {
    expect(frontPreview("Define $K_m$ and $V_{max}$.")).toBe("Define Kₘ and Vₘₐₓ.")
  })

  it("flattens the spaced dollars an Anki import writes", () => {
    expect(frontPreview("Square $ x^2 $ and $ \\frac{RT}{zF} $")).toBe("Square x² and RT/zF")
  })
})

describe("backPreview", () => {
  it("shows the words behind the format bar's markers on one line", () => {
    expect(backPreview("**Tokyo**\n- ==capital==\n- `since 1868`")).toBe("Tokyo capital since 1868")
  })
})

describe("frontPreview with formatting", () => {
  it("drops the markers as well as the cloze answer", () => {
    expect(frontPreview("The **capital** of {{c1::Japan}}")).toBe("The capital of […]")
  })
})

describe("typeMarker", () => {
  it("marks a cloze card with braces and an occlusion card with an image, named for assistive tech", () => {
    expect(typeMarker("cloze")).toEqual({ icon: "braces", labelKey: null })
    expect(typeMarker("occlusion")).toEqual({ icon: "image", labelKey: "CardTypeOcclusion" })
  })

  it("leaves a plain card unmarked", () => {
    expect(typeMarker("classic")).toBeNull()
  })
})

describe("backCell", () => {
  it("shows the label of an occlusion card, or No label when the mask has none", () => {
    expect(backCell("occlusion", "Rough ER", "No label")).toBe("Rough ER")
    expect(backCell("occlusion", "  ", "No label")).toBe("No label")
  })

  it("leaves an empty back empty on every other kind of card", () => {
    expect(backCell("classic", "", "No label")).toBe("")
    expect(backCell("cloze", "", "No label")).toBe("")
  })
})


describe("introductionDay", () => {
  it("puts the cards inside today's allowance on day 0", () => {
    expect(introductionDay(0, 5, 20)).toBe(0)
    expect(introductionDay(4, 5, 20)).toBe(0)
  })

  it("starts the next day right after today's allowance and fills a day at a time", () => {
    expect(introductionDay(5, 5, 20)).toBe(1)
    expect(introductionDay(24, 5, 20)).toBe(1)
    expect(introductionDay(25, 5, 20)).toBe(2)
  })

  it("starts tomorrow when today's allowance is spent", () => {
    expect(introductionDay(0, 0, 20)).toBe(1)
    expect(introductionDay(19, 0, 20)).toBe(1)
    expect(introductionDay(20, 0, 20)).toBe(2)
  })

  it("has no day for a deck that introduces no new cards", () => {
    expect(introductionDay(3, 0, 0)).toBeNull()
    expect(introductionDay(0, 2, 0)).toBe(0)
  })
})

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${params[0]}` : key)

describe("introductionText", () => {
  it("names today and tomorrow", () => {
    expect(introductionText(0, t)).toBe("DueToday")
    expect(introductionText(1, t)).toBe("DueTomorrow")
  })

  it("counts days, then months once the queue is far out", () => {
    expect(introductionText(12, t)).toBe("DueInDaysLongFormat:12")
    expect(introductionText(59, t)).toBe("DueInDaysLongFormat:59")
    expect(introductionText(60, t)).toBe("DueInMonthsFormat:2")
    expect(introductionText(200, t)).toBe("DueInMonthsFormat:7")
  })

  it("reads New when the deck never introduces the card", () => {
    expect(introductionText(null, t)).toBe("CardStateNew")
  })
})

function view(fsrsState: "new" | "review" | "learning", dueDate: string, state: "active" | "suspended" = "active"): CardViewDto {
  return {
    card: { state } as CardViewDto["card"],
    schedule: { dueDate, fsrsState } as CardViewDto["schedule"],
  }
}

describe("dueLabel", () => {
  const now = Date.UTC(2026, 10, 23, 12)

  it("never calls a new card overdue, however old its stored date is", () => {
    const old = view("new", "2026-04-26T00:00:00Z")
    expect(dueLabel(old, now, t)).toEqual({ text: "CardStateNew", isDue: false })
    expect(dueLabel(old, now, t, 0)).toEqual({ text: "DueToday", isDue: false })
    expect(dueLabel(old, now, t, 3)).toEqual({ text: "DueInDaysLongFormat:3", isDue: false })
  })

  it("keeps overdue for review and learning cards", () => {
    expect(dueLabel(view("review", "2026-11-13T00:00:00Z"), now, t)).toEqual({ text: "DueOverdueFormat:10", isDue: true })
    expect(dueLabel(view("learning", "2026-11-23T10:00:00Z"), now, t)).toEqual({ text: "DueToday", isDue: true })
  })

  it("keeps the relative day for a review that is not due yet", () => {
    expect(dueLabel(view("review", "2026-11-26T12:00:00Z"), now, t)).toEqual({ text: "DueInDaysLongFormat:3", isDue: false })
  })

  it("shows a dash for a suspended card", () => {
    expect(dueLabel(view("new", "2026-04-26T00:00:00Z", "suspended"), now, t, 0)).toEqual({ text: "-", isDue: false })
  })
})
