import { describe, expect, it } from "vitest"

import type { Command } from "./commands"
import { backspaceStep, escapeStep, leadsIntoCommands, type PaletteView } from "./flow"

const SEARCH: PaletteView = { kind: "search" }
const COMMANDS: PaletteView = { kind: "commands" }
const CHOOSE: PaletteView = { kind: "choose", command: { id: "theme" } as Command }

describe("escapeStep", () => {
  it("closes an open picker before anything else", () => {
    expect(escapeStep(CHOOSE, "tags", true)).toBe("close-picker")
    expect(escapeStep(SEARCH, null, true)).toBe("close-picker")
  })

  it("then leaves the token, one level at a time", () => {
    expect(escapeStep(CHOOSE, null, false)).toBe("back-to-commands")
    expect(escapeStep(COMMANDS, null, false)).toBe("back-to-search")
  })

  it("then clears the scope, and only then closes", () => {
    expect(escapeStep(SEARCH, "tags", false)).toBe("clear-scope")
    expect(escapeStep(SEARCH, null, false)).toBe("close")
  })
})

describe("backspaceStep", () => {
  it("leaves the token from an empty field", () => {
    expect(backspaceStep(CHOOSE, null, "")).toBe("back-to-commands")
    expect(backspaceStep(COMMANDS, null, "")).toBe("back-to-search")
    expect(backspaceStep(SEARCH, "tags", "")).toBe("clear-scope")
  })

  it("does nothing while there is text, or when there is no token", () => {
    expect(backspaceStep(COMMANDS, null, "n")).toBeNull()
    expect(backspaceStep(SEARCH, null, "")).toBeNull()
  })
})

describe("leadsIntoCommands", () => {
  it("turns a leading > into the token", () => {
    expect(leadsIntoCommands(SEARCH, null, "", ">")).toBe(true)
    expect(leadsIntoCommands(SEARCH, null, "", ">new")).toBe(true)
    expect(leadsIntoCommands(SEARCH, null, "typed before", ">")).toBe(true)
  })

  it("leaves a > typed later, or inside a mode, as text", () => {
    expect(leadsIntoCommands(SEARCH, null, "a", "a>")).toBe(false)
    expect(leadsIntoCommands(COMMANDS, null, "", ">")).toBe(false)
    expect(leadsIntoCommands(SEARCH, "tags", "", ">")).toBe(false)
  })
})
