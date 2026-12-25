// @vitest-environment jsdom

import { expect, it } from "vitest"

import { writeClipboard } from "./clipboard"

it("writes the line breaks of a cell as HTML line breaks", () => {
  const formats = new Map<string, string>()
  const data = { setData: (format: string, value: string) => formats.set(format, value) } as unknown as DataTransfer

  writeClipboard(data, { databaseId: "db", columns: [{ propertyId: "note", type: "text" }], rows: [[{ text: "one\n<two>" }]] })

  const holder = document.createElement("div")
  holder.innerHTML = formats.get("text/html")!
  expect(holder.querySelectorAll("br")).toHaveLength(1)
  expect(holder.textContent).toBe("one<two>")
})
