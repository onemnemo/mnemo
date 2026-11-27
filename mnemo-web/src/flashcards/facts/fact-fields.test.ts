import { describe, expect, it } from "vitest"

import type { CardTypeDto } from "@/api/types"

import { emptyDraft } from "./fact-draft"
import { optionalFieldIds, typeIcon, waitingFields } from "./fact-fields"

const type = (over: Partial<CardTypeDto>): CardTypeDto => ({
  id: "t",
  name: "t",
  isBuiltIn: false,
  fields: [
    { id: "front", name: "Front", hint: null },
    { id: "back", name: "Back", hint: null },
    { id: "extra", name: "Extra", hint: null },
  ],
  sortFieldId: "front",
  layouts: [
    { id: "a", name: "Forward", front: "{{Front}}", back: "{{Back}}", requires: null },
    { id: "b", name: "Reverse", front: "{{Back}}", back: "{{Front}}", requires: "back" },
  ],
  generator: null,
  generateFrom: null,
  createdAt: "",
  updatedAt: "",
  ...over,
})

describe("optionalFieldIds", () => {
  it("leaves out the fields an always firing card reads", () => {
    expect(optionalFieldIds(type({}))).toEqual(new Set(["extra"]))
  })

  it("makes every field but the source optional on a cloze type", () => {
    expect(optionalFieldIds(type({ generator: "cloze", generateFrom: "front" }))).toEqual(new Set(["back", "extra"]))
  })

  it("makes no field optional on an occlusion type", () => {
    expect(optionalFieldIds(type({ generator: "occlusion" })).size).toBe(0)
  })
})

describe("typeIcon", () => {
  it("picks the glyph from what the type makes", () => {
    expect(typeIcon(type({ generator: "occlusion" }))).toBe("image")
    expect(typeIcon(type({ generator: "cloze" }))).toBe("braces")
    expect(typeIcon(type({}))).toBe("arrow-left-right")
    expect(typeIcon(type({ layouts: [] }))).toBe("rectangle-horizontal")
  })
})

describe("waitingFields", () => {
  const tipFor = (field: string, layout: string) => `${layout} needs ${field}`

  it("counts a held back card against the field it waits on", () => {
    const waiting = waitingFields(type({}), { ...emptyDraft("d", "t"), values: { front: "Haus" } }, tipFor)
    expect(waiting.get("back")).toEqual({ count: 1, tip: "Reverse needs Back" })
  })

  it("is empty once the field has text", () => {
    const waiting = waitingFields(type({}), { ...emptyDraft("d", "t"), values: { front: "Haus", back: "house" } }, tipFor)
    expect(waiting.size).toBe(0)
  })

  it("joins the tips when several cards wait on one field", () => {
    const many = type({
      layouts: [
        { id: "b", name: "Reverse", front: "{{Back}}", back: "{{Front}}", requires: "back" },
        { id: "c", name: "Spelling", front: "{{Back}}", back: "{{Front}}", requires: "back" },
      ],
    })
    expect(waitingFields(many, emptyDraft("d", "t"), tipFor).get("back")).toEqual({
      count: 2,
      tip: "Reverse needs Back, Spelling needs Back",
    })
  })
})
