import { describe, expect, it } from "vitest"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import { fittingSlots, listSlots, sameSlots } from "./list-slots"

const row = (values: Record<string, unknown>) => ({ noteId: "r", title: "", values }) as unknown as DatabaseRow
const date = (start: string, end?: string) => ({ kind: "date", value: { start, ...(end ? { end } : {}) } })
const options = (...names: string[]) => ({ options: names.map((name, index) => ({ kind: "item", item: { id: `o${String(index)}`, name } })) })
const widthOf = (property: object, ...rows: DatabaseRow[]) => listSlots([{ id: "p", ...property } as Property], rows, "en", 2026)[0]?.width

describe("listSlots", () => {
  it("leaves out a property no row has a value for", () => {
    const properties = [{ id: "a", type: "date" }, { id: "b", type: "date" }] as Property[]
    expect(listSlots(properties, [row({ b: date("2026-12-22") }), row({})], "en", 2026).map((slot) => slot.property.id)).toEqual(["b"])
  })

  it("is wide enough for the longest option, up to a limit", () => {
    const value = row({ p: { kind: "option", type: "select", optionId: "o0" } })
    const short = widthOf({ type: "select", config: options("Done") }, value)
    const long = widthOf({ type: "select", config: options("Done", "In progress") }, value)
    expect(long).toBeGreaterThan(short)
    // Wide letters count as wide. The pill needs about 63.
    expect(widthOf({ type: "select", config: options("Medium") }, value)).toBeGreaterThanOrEqual(64)
    expect(widthOf({ type: "select", config: options("A name that goes on and on and on") }, value)).toBe(180)
  })

  it("gives a date room for a year, a time or an end only when a row has one", () => {
    const plain = widthOf({ type: "date" }, row({ p: date("2026-12-22") }))
    const year = widthOf({ type: "date" }, row({ p: date("2026-12-22") }), row({ p: date("2027-01-03") }))
    const time = widthOf({ type: "date" }, row({ p: date("2026-12-22T09:30") }))
    const range = widthOf({ type: "date" }, row({ p: date("2026-12-22", "2026-12-24") }))
    expect(plain).toBeLessThan(70)
    for (const wider of [year, time, range]) expect(wider).toBeGreaterThan(plain)
  })

  it("gives a number room for the widest one, whichever row has it", () => {
    const number = (value: number) => row({ p: { kind: "number", value } })
    const small = widthOf({ type: "number" }, number(4), number(12))
    expect(small).toBe(48)
    expect(widthOf({ type: "number" }, number(4), number(9780141439518))).toBeGreaterThan(95)
    expect(widthOf({ type: "number" }, number(-123456), number(4))).toBeGreaterThan(small)
    expect(widthOf({ type: "number" }, number(0.123456789), number(500))).toBeGreaterThan(small)
    expect(widthOf({ type: "number", config: { format: "separators", decimals: 2 } }, number(12345678.9))).toBeGreaterThan(widthOf({ type: "number" }, number(12345678.9)))
  })

  it("fits a text to its longest value, up to a limit", () => {
    const text = (value: string) => row({ p: { kind: "text", value } })
    const short = widthOf({ type: "text" }, text("Oslo"), text("Rome"))
    expect(short).toBe(48)
    expect(widthOf({ type: "text" }, text("Oslo"), text("Copenhagen, Denmark"))).toBeGreaterThan(short)
    expect(widthOf({ type: "text" }, text("Oslo"), text("a".repeat(400)))).toBe(240)
  })

  it("compares slots by what they hold", () => {
    const property = { id: "p", type: "check" } as Property
    expect(sameSlots([{ property, width: 20 }], [{ property, width: 20 }])).toBe(true)
    expect(sameSlots([{ property, width: 20 }], [{ property, width: 24 }])).toBe(false)
  })
})

describe("fittingSlots", () => {
  const slots = [90, 60, 160].map((width) => ({ property: { id: "p", type: "text" } as Property, width }))

  it("drops whole properties from the end as the row gets narrower", () => {
    // 200 for the title and 16 before each slot. The width does not include the row padding.
    expect(fittingSlots(slots, 574)).toBe(3)
    expect(fittingSlots(slots, 573)).toBe(2)
    expect(fittingSlots(slots, 480)).toBe(2)
  })

  it("lets the title give way on a phone, so the first property still shows", () => {
    expect(fittingSlots(slots, 340)).toBe(2)
    expect(fittingSlots(slots, 262)).toBe(1)
    expect(fittingSlots(slots, 200)).toBe(0)
  })
})
