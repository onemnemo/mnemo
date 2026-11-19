import { describe, expect, it } from "vitest"

import { compact, resolve, type DesiredPlacement, type WidgetPlacement } from "./engine"

const d = (column: number, row: number, columns = 1, rows = 1): DesiredPlacement => ({ column, row, size: { columns, rows } })
const p = (column: number, row: number, columnSpan = 1, rowSpan = 1): WidgetPlacement => ({ column, row, columnSpan, rowSpan })

/** What the board draws for a list of desired cells, anchor included. */
const settle = (desired: DesiredPlacement[], anchor = -1) => compact(resolve(desired, 4, anchor), 4, anchor)

describe("compact", () => {
  it("pulls a floating tile up into the empty rows above it", () => {
    expect(settle([d(0, 0), d(0, 3)])).toEqual([p(0, 0), p(0, 1)])
  })

  it("lets a tile fill a hole beside a taller neighbour", () => {
    expect(settle([d(0, 0, 1, 2), d(1, 0), d(1, 2)])).toEqual([p(0, 0, 1, 2), p(1, 0), p(1, 1)])
  })

  it("does not move a tile that is already as high as it can go", () => {
    const board = [p(0, 0, 2), p(2, 0, 2), p(0, 1, 1, 2)]
    expect(compact(board, 4)).toEqual(board)
  })

  it("holds a wide tile under the tiles that block it", () => {
    expect(settle([d(0, 0), d(2, 0), d(0, 1, 4)])).toEqual([p(0, 0), p(2, 0), p(0, 1, 4)])
  })

  it("lets the anchor rise as far as the settled tiles allow", () => {
    expect(settle([d(0, 0), d(0, 5)], 1)).toEqual([p(0, 0), p(0, 1)])
  })

  it("swaps a tile dropped below a neighbour that can rise over it", () => {
    // A column of three: drag the first onto the second's cell.
    expect(settle([d(0, 1), d(0, 1), d(0, 2)], 0)).toEqual([p(0, 1), p(0, 0), p(0, 2)])
  })
})
