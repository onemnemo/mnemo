import { expect, it } from "vitest"

import vectors from "../model/fixtures/value-vectors.json"
import { runView } from "./engine"
import { makeRow, schemaOf, viewOf } from "./test-support"

/** The ids of two rows with these dates after a sort by date. The first one comes first in manual order. */
function sorted(first: [string, object], second: [string, object], zone: string): string[] {
  const schema = schemaOf({ sorts: [{ id: "s", propertyId: "dt", direction: "asc" }] })
  const rows = [first, second].map(([id, value], index) => makeRow(id, { sortKey: String(index), values: { dt: { t: "date", v: value } } }))
  const result = runView({ schema, view: viewOf(schema), rows, search: "", zone, locale: "en", hideEmptyDefault: false })
  return result.groups[0].rows.map((row) => row.noteId)
}

/** `ValueVectorTests.cs` uses the same vectors. */
it.each(vectors.dateOrder)("sorts dates as the vector says: $name", ({ a, b, zone, expected }) => {
  const order = expected === 1 ? ["b", "a"] : ["a", "b"]

  expect(sorted(["a", a], ["b", b], zone)).toEqual(order)
  expect(sorted(["b", b], ["a", a], zone)).toEqual(expected === 0 ? ["b", "a"] : order)
})
