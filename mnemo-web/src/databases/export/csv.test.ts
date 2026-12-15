import { describe, expect, it } from "vitest"

import type { Property } from "../model/schema"
import { exportedProperties, formatCsv, viewTable } from "./csv"

const title: Property = { id: "title", type: "title", name: "Name" }
const status: Property = { id: "s", type: "text", name: "Status" }
const done: Property = { id: "d", type: "check", name: "" }

describe("formatCsv", () => {
  it("starts with a byte order mark and ends rows with CRLF", () => {
    expect(formatCsv([["a", "b"], ["c", "d"]])).toBe("﻿a,b\r\nc,d\r\n")
  })

  it("quotes separators, quotes, line breaks and edge spaces", () => {
    expect(formatCsv([["a,b", 'say "hi"', "one\ntwo", " lead", "trail ", "plain"]])).toBe(
      '﻿"a,b","say ""hi""","one\ntwo"," lead","trail ",plain\r\n',
    )
  })

  it("writes a formula-like value as it is", () => {
    expect(formatCsv([["=1+1", "-3", "@a"]])).toBe("﻿=1+1,-3,@a\r\n")
  })
})

describe("exportedProperties", () => {
  it("puts the title first when the view shows it later", () => {
    expect(exportedProperties([status, title], [title, status])).toEqual([title, status])
  })

  it("adds the title when the view hides it", () => {
    expect(exportedProperties([status], [title, status])).toEqual([title, status])
  })
})

describe("viewTable", () => {
  it("writes the header from the name callback and each row in the text form", () => {
    const row = { title: "Buy milk", createdAt: null, modifiedAt: null, updatedAt: null, values: { s: { kind: "text" as const, tag: "text" as const, value: "Open" } } }
    expect(viewTable([title, status, done], [row], (p) => p.name || "Untitled")).toEqual([
      ["Name", "Status", "Untitled"],
      ["Buy milk", "Open", "false"],
    ])
  })
})
