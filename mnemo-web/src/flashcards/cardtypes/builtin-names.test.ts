import { describe, expect, it } from "vitest"

import type { CardTypeDto } from "@/api/types"
import type { TranslateFn } from "@/i18n/types"

import { cardTypeName, displayNames, draftFieldName, draftLayoutName, localizeCardType } from "./builtin-names"

const t: TranslateFn = (ns, key) => `${ns}.${key}`

function basic(over: Partial<CardTypeDto> = {}): CardTypeDto {
  return {
    id: "basic",
    name: "Basic",
    isBuiltIn: true,
    fields: [
      { id: "front", name: "Front", hint: "The question" },
      { id: "back", name: "Back", hint: "The answer" },
    ],
    sortFieldId: "front",
    layouts: [{ id: "recognition", name: "Recognition", front: "{{Front}}", back: "{{Back}}", requires: null }],
    generator: null,
    generateFrom: null,
    createdAt: "",
    updatedAt: "",
    ...over,
  }
}

describe("cardTypeName", () => {
  it("translates a built-in type that still has its shipped name", () => {
    expect(cardTypeName(t, "basic", "Basic")).toBe("Flashcards.BuiltInTypeBasic")
    expect(cardTypeName(t, "occlusion", "Image occlusion")).toBe("Flashcards.CardTypeOcclusion")
  })

  it("shows the name the user gave a built-in type", () => {
    expect(cardTypeName(t, "basic", "My basic")).toBe("My basic")
  })

  it("leaves a type the user made alone, even when it is called Basic", () => {
    expect(cardTypeName(t, "3f2a", "Basic", false)).toBe("Basic")
    expect(cardTypeName(t, "3f2a", "Basic")).toBe("Basic")
  })
})

describe("localizeCardType", () => {
  it("translates the names and hints of a built-in type and keeps the ids and templates", () => {
    const shown = localizeCardType(t, basic())

    expect(shown.name).toBe("Flashcards.BuiltInTypeBasic")
    expect(shown.fields.map((field) => field.name)).toEqual(["Flashcards.BuiltInFieldFront", "Flashcards.BuiltInFieldBack"])
    expect(shown.fields.map((field) => field.hint)).toEqual(["Flashcards.BuiltInHintQuestion", "Flashcards.BuiltInHintAnswer"])
    expect(shown.layouts[0].name).toBe("Flashcards.BuiltInLayoutRecognition")
    expect(shown.layouts[0].front).toBe("{{Front}}")
    expect(shown.fields.map((field) => field.id)).toEqual(["front", "back"])
  })

  it("shows a renamed field and a hint the user wrote as typed", () => {
    const type = basic({
      fields: [
        { id: "front", name: "Question", hint: "Ask it plainly" },
        { id: "back", name: "Back", hint: null },
      ],
    })

    const shown = localizeCardType(t, type)

    expect(shown.fields[0]).toMatchObject({ name: "Question", hint: "Ask it plainly" })
    expect(shown.fields[1]).toMatchObject({ name: "Flashcards.BuiltInFieldBack", hint: null })
  })

  it("reads the Extra hint stored by older profiles", () => {
    const cloze = basic({
      id: "cloze",
      name: "Cloze",
      fields: [{ id: "extra", name: "Extra", hint: "Shown on every card from this fact" }],
    })

    expect(localizeCardType(t, cloze).fields[0].hint).toBe("Flashcards.BuiltInHintExtra")
  })

  it("returns a type the user made unchanged", () => {
    const own = basic({ id: "9c1d", isBuiltIn: false })

    expect(localizeCardType(t, own)).toBe(own)
  })
})

describe("displayNames", () => {
  it("words the stored field and layout names for tips and tooltips", () => {
    const names = displayNames(t, basic())

    expect(names.field("Front")).toBe("Flashcards.BuiltInFieldFront")
    expect(names.layout("Recognition")).toBe("Flashcards.BuiltInLayoutRecognition")
  })

  it("keeps a renamed layout and an unknown name as typed", () => {
    const names = displayNames(t, basic({ layouts: [{ id: "recognition", name: "Forward", front: "{{Front}}", back: "{{Back}}", requires: null }] }))

    expect(names.layout("Forward")).toBe("Forward")
    expect(names.field("Nothing")).toBe("Nothing")
  })
})

describe("the card type editor", () => {
  const owner = { serverId: "basic", name: "Basic", isBuiltIn: true }

  it("shows shipped field and layout names in the app language", () => {
    expect(draftFieldName(t, owner, "Front")).toBe("Flashcards.BuiltInFieldFront")
    expect(draftLayoutName(t, owner, "Recognition")).toBe("Flashcards.BuiltInLayoutRecognition")
  })

  it("shows names the user typed, and the names of a type the user made, as they are", () => {
    expect(draftFieldName(t, owner, "Question")).toBe("Question")
    expect(draftFieldName(t, { ...owner, serverId: "9c1d", isBuiltIn: false }, "Front")).toBe("Front")
  })
})
