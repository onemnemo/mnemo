import { describe, expect, it } from "vitest"

import { boardDropPlace, type ColumnBox } from "./board-drag"

const cards = (left: number, ids: string[]) => ({
  left,
  right: left + 272,
  top: 0,
  bodyTop: 40,
  cards: ids.map((id, index) => ({ id, top: 40 + index * 80, bottom: 40 + index * 80 + 74 })),
})
const columns: ColumnBox[] = [
  { key: "opt:a", takesCards: true, ...cards(0, ["r1", "r2", "r3"]) },
  { key: "opt:b", takesCards: true, ...cards(284, []) },
  { key: "opt:gone", takesCards: false, ...cards(568, ["r9"]) },
]
const from = (id: string, columnKey = "opt:a") => ({ id, columnKey })

describe("boardDropPlace", () => {
  it("puts the card above the first card whose middle is below the pointer", () => {
    expect(boardDropPlace(columns, 100, 50, from("r9", "opt:gone"))).toMatchObject({ columnKey: "opt:a", index: 0, beforeRowId: "r1", lineTop: 36 })
    expect(boardDropPlace(columns, 100, 130, from("r9", "opt:gone"))).toMatchObject({ columnKey: "opt:a", index: 1, afterRowId: "r1", beforeRowId: "r2" })
    expect(boardDropPlace(columns, 100, 900, from("r9", "opt:gone"))).toMatchObject({ columnKey: "opt:a", index: 3, afterRowId: "r3" })
  })

  it("counts the column's cards without the one being dragged", () => {
    const place = boardDropPlace(columns, 100, 250, from("r1"))
    expect(place).toMatchObject({ index: 2, afterRowId: "r3", unchanged: false })
    expect(place).not.toHaveProperty("beforeRowId")
  })

  it("says when the card would land where it is", () => {
    expect(boardDropPlace(columns, 100, 150, from("r2"))?.unchanged).toBe(true)
    expect(boardDropPlace(columns, 100, 50, from("r2"))?.unchanged).toBe(false)
  })

  it("drops into an empty column under its header", () => {
    expect(boardDropPlace(columns, 300, 400, from("r1"))).toEqual({ columnKey: "opt:b", index: 0, lineTop: 40, unchanged: false })
  })

  it("takes the nearest column when the pointer is between or beyond them", () => {
    expect(boardDropPlace(columns, 276, 50, from("r1"))?.columnKey).toBe("opt:a")
    expect(boardDropPlace(columns, -40, 50, from("r9", "opt:gone"))?.columnKey).toBe("opt:a")
  })

  it("refuses a column that takes no cards, unless the card is already there", () => {
    expect(boardDropPlace(columns, 600, 50, from("r1"))).toBeNull()
    expect(boardDropPlace(columns, 600, 50, from("r9", "opt:gone"))).toMatchObject({ columnKey: "opt:gone", unchanged: true })
  })
})
