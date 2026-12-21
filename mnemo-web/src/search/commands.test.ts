import { describe, expect, it } from "vitest"

import { createTranslate } from "@/i18n/translate"
import { mergedEnglishBundle, resolves } from "@/i18n/test-bundle"

import {
  availableCommands,
  commandSections,
  COMMANDS,
  fuzzy,
  rankChoices,
  SUGGESTED,
  type CommandEntry,
} from "./commands"

const bundle = mergedEnglishBundle()
const t = createTranslate(bundle)

function entries(): CommandEntry[] {
  return COMMANDS.map((command) => ({ command, label: t(command.label[0], command.label[1]), chord: null }))
}

describe("command table", () => {
  it.each(COMMANDS.map((command) => [command.id, command] as const))("resolves the name of %s", (_id, command) => {
    expect(resolves(bundle, command.label[0], command.label[1]), `${command.label.join("/")} is missing`).toBe(true)
  })

  it("names every suggested command", () => {
    const ids = new Set(COMMANDS.map((command) => command.id))
    for (const id of SUGGESTED) expect(ids.has(id)).toBe(true)
  })

  it("hides the commands that need a deck until there is one", () => {
    const none = availableCommands(COMMANDS, { hasDecks: false }).map((command) => command.id)
    expect(none).not.toContain("study")
    expect(none).not.toContain("cram")
    expect(availableCommands(COMMANDS, { hasDecks: true }).map((command) => command.id)).toContain("cram")
  })
})

describe("commandSections", () => {
  it("groups commands in a fixed order when nothing is typed", () => {
    const sections = commandSections(entries(), "")
    expect(sections.map((section) => section.group)).toEqual(["create", "study", "goto", "appearance"])
    expect(sections[0].entries.map((entry) => entry.label)).toEqual(["New page", "New database", "New deck", "New mindmap", "New folder"])
  })

  it("ranks matches in one list, best first", () => {
    const sections = commandSections(entries(), "new")
    expect(sections).toHaveLength(1)
    expect(sections[0].group).toBeNull()
    expect(sections[0].entries.slice(0, 5).map((entry) => entry.label)).toEqual(["New page", "New database", "New deck", "New mindmap", "New folder"])
  })

  it("finds a command by the letters of its name in order", () => {
    const labels = commandSections(entries(), "tsb")[0].entries.map((entry) => entry.label)
    expect(labels).toContain("Toggle sidebar")
  })

  it("returns nothing when nothing fits", () => {
    expect(commandSections(entries(), "zzzz")).toEqual([])
  })
})

describe("fuzzy", () => {
  it("scores a prefix over a word start over a mid-word match", () => {
    const prefix = fuzzy("Theme", "the")!.score
    const word = fuzzy("Dark theme", "the")!.score
    const middle = fuzzy("Bathed", "the")!.score
    expect(prefix).toBeGreaterThan(word)
    expect(word).toBeGreaterThan(middle)
  })

  it("reports the positions that matched", () => {
    expect(fuzzy("Study due cards", "due")!.idx).toEqual([6, 7, 8])
  })

  it("is null for an empty query", () => {
    expect(fuzzy("Theme", "  ")).toBeNull()
  })
})

describe("rankChoices", () => {
  const choices = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "system", label: "System" },
  ]

  it("keeps the order when nothing is typed", () => {
    expect(rankChoices(choices, "").map((entry) => entry.choice.value)).toEqual(["light", "dark", "system"])
  })

  it("narrows to what fits", () => {
    expect(rankChoices(choices, "dar").map((entry) => entry.choice.value)).toEqual(["dark"])
  })
})
