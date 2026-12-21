import { describe, expect, it } from "vitest"

import { cellText, copiedCell, formatTsv, parseForProperty, parseTsv, readCells, storedCell, type CopiedBlock } from "./clipboard"
import { readRepoText } from "@/i18n/test-bundle"
import { intlLocale } from "@/i18n/intl-locale"

import type { DatabaseRow } from "../api"
import { DATE_FORMATS } from "./format"
import type { Property } from "../model/schema"

describe("tab-separated text", () => {
  it("writes Excel's form and quotes tabs, line breaks and quotes", () => {
    expect(formatTsv([["a", "b\tc"], ['say "hi"', "x\ny"]])).toBe('a\t"b\tc"\r\n"say ""hi"""\t"x\ny"')
  })

  it("reads rows ended by CRLF, LF or CR and drops one trailing row end", () => {
    expect(parseTsv("a\tb\r\nc\td\r\n")).toEqual([["a", "b"], ["c", "d"]])
    expect(parseTsv("a\nb\rc")).toEqual([["a"], ["b"], ["c"]])
  })

  it("reads quoted values with tabs, newlines and doubled quotes, and pads ragged rows", () => {
    expect(parseTsv('"a\tb"\t"x""y"\n"line1\nline2"')).toEqual([["a\tb", 'x"y'], ["line1\nline2", ""]])
    expect(parseTsv("1\t2\t3\n4")).toEqual([["1", "2", "3"], ["4", "", ""]])
  })

  it("keeps empty values and round trips what it writes", () => {
    const rows = [["", "a", ""], ["b\tc", "", 'q"']]
    expect(parseTsv(formatTsv(rows))).toEqual(rows)
    expect(parseTsv("")).toEqual([])
  })

  it("does not throw on an unterminated quote", () => {
    expect(parseTsv('"open\tstill')).toEqual([["open\tstill"]])
  })
})

const select: Property = {
  id: "s",
  type: "select",
  config: { options: [{ kind: "item", item: { id: "o1", name: "Todo" } }, { kind: "item", item: { id: "o2", name: "Done", deleted: true } }] },
} as unknown as Property
const status: Property = { id: "st", type: "status", config: { options: [{ kind: "item", item: { id: "o1", name: "Todo", group: "todo" } }] } } as unknown as Property

describe("parseForProperty", () => {
  it("reads numbers with a trailing percent and leaves text that is not a number", () => {
    const number = { id: "n", type: "number" } as Property
    expect(parseForProperty(number, "1,5", "de")).toEqual({ kind: "cell", cell: { kind: "number", value: 1.5 } })
    expect(parseForProperty(number, "50%", "en")).toEqual({ kind: "cell", cell: { kind: "number", value: 50 } })
    expect(parseForProperty(number, "abc", "en")).toEqual({ kind: "misfit" })
    expect(parseForProperty(number, "", "en")).toEqual({ kind: "cell", cell: null })
  })

  it("matches an option by name without regard to case and names a new one for a select", () => {
    expect(parseForProperty(select, "todo", "en")).toEqual({ kind: "cell", cell: { kind: "option", tag: "select", optionId: "o1" } })
    expect(parseForProperty(select, "Done", "en")).toMatchObject({ cell: { kind: "named", names: ["Done"] } })
  })

  it("never creates a status option", () => {
    expect(parseForProperty(status, "Todo", "en")).toMatchObject({ kind: "cell" })
    expect(parseForProperty(status, "Blocked", "en")).toEqual({ kind: "misfit" })
  })

  it("splits a multi on commas and names the ones it lacks", () => {
    const multi = { ...select, type: "multi" } as Property
    expect(parseForProperty(multi, "Todo, New", "en")).toEqual({ kind: "cell", cell: { kind: "named", cell: { kind: "multi", optionIds: ["o1"] }, names: ["New"] } })
  })

  it("reads checkbox words, dates and a date range, and refuses the rest", () => {
    const check = { id: "c", type: "check" } as Property
    const date = { id: "d", type: "date" } as Property
    expect(parseForProperty(check, "Yes", "en")).toEqual({ kind: "cell", cell: { kind: "check", value: true } })
    expect(parseForProperty(check, "maybe", "en")).toEqual({ kind: "misfit" })
    expect(parseForProperty(date, "2026-12-24", "en")).toEqual({ kind: "cell", cell: { kind: "date", value: { start: "2026-12-24" } } })
    expect(parseForProperty(date, "2026-12-24 → 2026-12-26", "en")).toEqual({ kind: "cell", cell: { kind: "date", value: { start: "2026-12-24", end: "2026-12-26" } } })
    expect(parseForProperty(date, "soon", "en")).toEqual({ kind: "misfit" })
  })

  it("never writes a read only type and writes a title as one line", () => {
    expect(parseForProperty({ id: "x", type: "created_time" } as Property, "a", "en")).toEqual({ kind: "readonly" })
    expect(parseForProperty({ id: "t", type: "title" } as Property, " a\tb\nc ", "en")).toEqual({ kind: "title", text: "a b c" })
  })
})

const words = { yes: "Yes", no: "No" }

describe("cellText", () => {
  it("writes the title, option names and a date range as the cells show them", () => {
    const row = { noteId: "r", title: "Dune", values: { s: { kind: "option", tag: "select", optionId: "o1" }, d: { kind: "date", value: { start: "2026-01-01", end: "2026-01-02" } } } } as unknown as DatabaseRow
    expect(cellText(row, { id: "title", type: "title" } as Property, "en", words)).toBe("Dune")
    expect(cellText(row, select, "en", words)).toBe("Todo")
    expect(cellText(row, { id: "d", type: "date" } as Property, "en", words)).toBe("Jan 1, 2026 → Jan 2, 2026")
    expect(cellText(row, { id: "d", type: "date", config: { format: "iso" } } as Property, "en", words)).toBe("2026-01-01 → 2026-01-02")
  })
})

describe("pasted dates", () => {
  const due = { id: "d", name: "Due", type: "date" }
  it.each([
    ["2026-12-24T15:00", { start: "2026-12-24T15:00" }],
    ["Dec 24, 2026, 3:00 PM", { start: "2026-12-24T15:00" }],
    ["Dec 24, 2026 → Dec 26, 2026", { start: "2026-12-24", end: "2026-12-26" }],
    ["2026-12-26 -> 2026-12-24", { start: "2026-12-24", end: "2026-12-26" }],
  ])("keeps what %s says", (text, value) => {
    expect(parseForProperty(due, text, "en")).toEqual({ kind: "cell", cell: { kind: "date", value } })
  })
})

const LANGUAGES = ["en", "de", "es", "ja", "nb"]
const rowOf = (value: unknown) => ({ noteId: "r", title: "", values: { p: value } }) as unknown as DatabaseRow

describe("the shown text read back", () => {
  it("writes numbers in the column's format", () => {
    const percent = { id: "p", type: "number", config: { format: "percent", decimals: 1 } } as Property
    const grouped = { id: "p", type: "number", config: { format: "separators", decimals: 2 } } as Property
    expect(cellText(rowOf({ kind: "number", value: 50 }), percent, "en", words)).toBe("50.0%")
    expect(cellText(rowOf({ kind: "number", value: 1234.5 }), grouped, "de", words)).toBe("1.234,50")
  })

  it.each(LANGUAGES)("leaves out the digits arithmetic adds in %s", (language) => {
    const property = { id: "p", type: "number" } as Property
    const locale = intlLocale(language)
    const text = cellText(rowOf({ kind: "number", value: -31.80000000000001 }), property, locale, words)
    expect(parseForProperty(property, text, locale)).toEqual({ kind: "cell", cell: { kind: "number", value: -31.8 } })
  })

  it.each(LANGUAGES)("reads every number a copy writes in %s", (language) => {
    const locale = intlLocale(language)
    for (const format of ["plain", "separators", "percent"]) {
      const property = { id: "p", type: "number", config: { format } } as Property
      for (const value of [0, 7, 1.5, 1.125, 12.125, -1234.5, 1234, 12345.678, 1234567, 0.001, 1e21]) {
        const text = cellText(rowOf({ kind: "number", value }), property, locale, words)
        expect(parseForProperty(property, text, locale), `${format} ${text}`).toEqual({ kind: "cell", cell: { kind: "number", value } })
      }
    }
  })

  it.each(LANGUAGES)("reads every date a copy writes in %s", (language) => {
    const locale = intlLocale(language)
    const values = Array.from({ length: 12 }, (_, month) => `2026-${String(month + 1).padStart(2, "0")}-05`).flatMap((day) => [
      { start: day },
      { start: `${day}T00:05` },
      { start: `${day}T12:30` },
      { start: `${day}T23:59` },
      { start: day, end: "2027-01-31" },
      { start: `${day}T09:00`, end: "2027-01-31T17:45" },
    ])
    for (const format of DATE_FORMATS) {
      for (const hour12 of [undefined, true, false]) {
        const property = { id: "p", type: "date", config: { format, hour12 } } as Property
        for (const value of values) {
          const text = cellText(rowOf({ kind: "date", value }), property, locale, words)
          expect(parseForProperty(property, text, locale), `${format} ${String(hour12)} ${text}`).toEqual({ kind: "cell", cell: { kind: "date", value } })
        }
      }
    }
  })

  it.each(LANGUAGES)("writes a checkbox as the words of %s and reads them back", (language) => {
    const strings = (JSON.parse(readRepoText("Mnemo.Infrastructure", "Languages", `${language}.json`)) as { NotesEditor: Record<string, string> }).NotesEditor
    const own = { yes: strings.DatabaseCheckYes, no: strings.DatabaseCheckNo }
    const check = { id: "p", type: "check" } as Property
    for (const value of [true, false]) {
      const text = cellText(rowOf({ kind: "check", value }), check, intlLocale(language), own)
      expect(parseForProperty(check, text, intlLocale(language))).toEqual({ kind: "cell", cell: { kind: "check", value } })
    }
    expect(cellText({ noteId: "r", title: "", values: {} } as unknown as DatabaseRow, check, intlLocale(language), own)).toBe(own.no)
  })
})

describe("the stored cells of a copy", () => {
  const block = (property: Property, cell: unknown, databaseId = "db"): CopiedBlock => ({ databaseId, columns: [{ propertyId: property.id, type: property.type! }], rows: [[{ text: "shown", cell }]] })
  const option = { t: "select", v: "o1" }

  it("keeps an option only in its own property and database, and only while the option is there", () => {
    expect(storedCell(block(select, option), 0, 0, select, "db")).toEqual({ kind: "option", tag: "select", optionId: "o1" })
    expect(storedCell(block(select, option), 0, 0, { ...select, id: "other" }, "db")).toBeUndefined()
    expect(storedCell(block(select, option, "far"), 0, 0, select, "db")).toBeUndefined()
    expect(storedCell(block(select, { t: "select", v: "o2" }), 0, 0, select, "db")).toBeUndefined()
    const multi = { ...select, type: "multi" } as Property
    expect(storedCell(block(multi, { t: "multi", v: ["o1", "gone"] }), 0, 0, multi, "db")).toBeUndefined()
  })

  it("carries a type with no options into any column of that type, and no other", () => {
    const from = { id: "a", type: "number" } as Property
    const to = { id: "b", type: "number" } as Property
    expect(storedCell(block(from, { t: "number", v: 3.75 }, "far"), 0, 0, to, "db")).toEqual({ kind: "number", value: 3.75 })
    expect(storedCell(block(from, null), 0, 0, to, "db")).toBeNull()
    expect(storedCell(block(from, { t: "number", v: 3 }), 0, 0, { id: "c", type: "text" } as Property, "db")).toBeUndefined()
  })

  it("takes a date without keys it does not know, and reads the text of one that is no date", () => {
    const date = { id: "p", type: "date" } as Property
    expect(storedCell(block(date, { t: "date", v: { start: "2026-01-01", junk: 1 } }), 0, 0, date, "db")).toStrictEqual({ kind: "date", value: { start: "2026-01-01" } })
    expect(storedCell(block(date, { t: "date", v: { start: "garbage" } }), 0, 0, date, "db")).toBeUndefined()
  })

  it("reads the text instead of a cell that is not a value of the column", () => {
    const number = { id: "p", type: "number" } as Property
    for (const cell of [{ t: "ref", v: ["x"] }, { t: "vector", v: 1 }, { t: "text", v: "1" }, 5]) expect(storedCell(block(number, cell), 0, 0, number, "db")).toBeUndefined()
  })

  it("takes no block that is not the app's own, and gives no stored cell for a title", () => {
    const good = block(select, option)
    expect(readCells(JSON.stringify({ version: 1, ...good }))).toMatchObject(good)
    for (const bad of ["", "{", "null", "[]", JSON.stringify({ ...good, version: 2 }), JSON.stringify({ version: 1, ...good, rows: [[]] }), JSON.stringify({ version: 1, ...good, rows: [[null]] })]) expect(readCells(bad)).toBeNull()
    expect(copiedCell({ noteId: "r", title: "Dune", values: {} } as unknown as DatabaseRow, { id: "title", type: "title" } as Property, "en", words)).toEqual({ text: "Dune" })
  })
})
