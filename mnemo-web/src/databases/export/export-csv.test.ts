import { describe, expect, it } from "vitest"

import { makeRow, multi, schemaOf, viewOf } from "../view/test-support"
import { viewExport } from "./export-csv"

describe("viewExport", () => {
  it("exports a row that shows in several groups once", () => {
    const schema = schemaOf({ group: { propertyId: "mu" } })
    const rows = [makeRow("1", { values: { mu: multi("a", "b") } }), makeRow("2", { values: { mu: multi("b") } })]

    expect(viewExport({ schema, view: viewOf(schema), rows, language: "en" }).rows.map((row) => row.noteId)).toEqual(["1", "2"])
  })
})
