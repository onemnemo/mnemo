import { describe, expect, it } from "vitest"

import type { DatabaseRow } from "../api"
import type { ViewGroupResult } from "../view/engine"
import { freezeGroups } from "./frozen-groups"

const row = (noteId: string, title: string, held = false) => ({ noteId, title, held, values: {} }) as unknown as DatabaseRow
const group = (key: string, rows: DatabaseRow[], calcs: Record<string, unknown> = {}) => ({ key, rows, calcs }) as unknown as ViewGroupResult

describe("freezeGroups", () => {
  it("keeps the snapshot's order with each row as it is now", () => {
    const snapshot = [group("a", [row("r1", "One"), row("r2", "Two")])]
    const current = [group("a", [row("r2", "Two"), row("r1", "One!")], { total: 2 })]
    const frozen = freezeGroups(snapshot, current, [row("r1", "One!"), row("r2", "Two")])
    expect(frozen[0].rows.map((each) => each.title)).toEqual(["One!", "Two"])
    expect(frozen[0].calcs).toEqual({ total: 2 })
  })

  it("drops rows that are gone or held", () => {
    const snapshot = [group("a", [row("r1", "One"), row("r2", "Two"), row("r3", "Three")])]
    const frozen = freezeGroups(snapshot, snapshot, [row("r1", "One"), row("r3", "Three", true)])
    expect(frozen[0].rows.map((each) => each.noteId)).toEqual(["r1"])
  })
})
