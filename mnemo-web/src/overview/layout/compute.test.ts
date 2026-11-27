import { describe, expect, it } from "vitest"

import {
  computePlacements,
  extentHeightForRows,
  placementsInOrder,
  readingOrder,
  settleOrder,
  type ChildDesc,
} from "./compute"
import { pack } from "./engine"
import { GAP, ROW_HEIGHT } from "./metrics"

function child(column: number, row: number, columns: number, rows: number): ChildDesc {
  return { column, row, size: { columns, rows } }
}

describe("computePlacements", () => {
  it("honours stored coordinates at the widest grid and lets a stored gap fall away", () => {
    const placements = computePlacements([child(0, 0, 1, 3), child(3, 0, 1, 1), child(3, 3, 1, 1)], 4, -1)

    expect(placements[0]).toEqual({ column: 0, row: 0, columnSpan: 1, rowSpan: 3 })
    expect(placements[1]).toEqual({ column: 3, row: 0, columnSpan: 1, rowSpan: 1 })
    expect(placements[2].row).toBe(1)
  })

  it("flow-packs below the widest grid and clamps a span wider than the grid", () => {
    const placements = computePlacements([child(0, 0, 1, 1), child(3, 2, 1, 1), child(0, 0, 4, 1)], 2, -1)

    expect(placements[1]).toEqual({ column: 1, row: 0, columnSpan: 1, rowSpan: 1 })
    expect(placements[2].columnSpan).toBe(2)
  })

  it("carries the drag anchor through at the widest grid only", () => {
    const pinned = [child(0, 0, 2, 1), child(0, 0, 2, 1)]

    expect(computePlacements(pinned, 4, 1)[1]).toEqual({ column: 0, row: 0, columnSpan: 2, rowSpan: 1 })
    expect(computePlacements(pinned, 2, 1)[0]).toEqual({ column: 0, row: 0, columnSpan: 2, rowSpan: 1 })
  })
})

describe("extentHeightForRows", () => {
  it("counts a gap between rows but none after the last", () => {
    expect(extentHeightForRows(1)).toBe(ROW_HEIGHT)
    expect(extentHeightForRows(3)).toBe(3 * ROW_HEIGHT + 2 * GAP)
  })

  it("is zero for a board with no rows, rather than a negative gap", () => {
    expect(extentHeightForRows(0)).toBe(0)
    expect(extentHeightForRows(-1)).toBe(0)
  })
})

describe("reading order and reflow", () => {
  const tile = (instanceId: string, column: number, row: number, columns: number, rows: number) => ({
    instanceId,
    ...child(column, row, columns, rows),
  })

  it("reads top to bottom and then left to right", () => {
    const board = [tile("a", 2, 0, 2, 1), tile("b", 0, 1, 1, 1), tile("c", 0, 0, 2, 1)]

    expect(readingOrder(board, computePlacements(board, 4, -1))).toEqual(["c", "a", "b"])
  })

  it("lays a packed order out unchanged at the widest grid, so release keeps what the drag showed", () => {
    const sizes = [
      { columns: 1, rows: 1 },
      { columns: 2, rows: 2 },
      { columns: 1, rows: 2 },
      { columns: 4, rows: 1 },
      { columns: 3, rows: 1 },
      { columns: 1, rows: 1 },
      { columns: 2, rows: 1 },
    ]
    const board = sizes.map((size, i) => ({ instanceId: String(i), column: -1, row: -1, size }))
    const order = ["3", "0", "5", "1", "6", "2", "4"]

    const shown = placementsInOrder(board, order, 4)
    const committed = order.map((id) => shown[Number(id)])

    expect(committed).toEqual(pack(order.map((id) => sizes[Number(id)]), 4))
    const cells = pack(order.map((id) => sizes[Number(id)]), 4)
    const stored = order.map((id, k) => ({ ...cells[k], size: sizes[Number(id)] }))
    expect(computePlacements(stored, 4, -1)).toEqual(committed)
  })

  it("leaves no empty cell above any tile, at every width", () => {
    const sizes = [
      { columns: 1, rows: 1 },
      { columns: 2, rows: 1 },
      { columns: 1, rows: 1 },
      { columns: 4, rows: 1 },
      { columns: 1, rows: 1 },
    ]
    const board = sizes.map((size, i) => ({ instanceId: String(i), column: -1, row: -1, size }))

    for (const columnCount of [4, 2, 1]) {
      const shown = placementsInOrder(board, ["0", "1", "2", "3", "4"], columnCount)
      for (const p of shown) {
        if (p.row === 0) continue
        const above = shown.some(
          (q) => q !== p && q.row + q.rowSpan === p.row && q.column < p.column + p.columnSpan && p.column < q.column + q.columnSpan,
        )
        expect(above).toBe(true)
      }
    }
  })
})

describe("what a release commits", () => {
  const sized = (id: string, columns: number, rows = 1) => ({ instanceId: id, column: -1, row: -1, size: { columns, rows } })
  type Tile = ReturnType<typeof sized>
  const stored = (children: Tile[], settled: ReturnType<typeof settleOrder>) => {
    const byId = new Map(children.map((c) => [c.instanceId, c]))
    return settled.order.map((id, k) => ({ ...(byId.get(id) as Tile), ...settled.cells[k] }))
  }
  const at = (children: Tile[], placed: { column: number; row: number }[], id: string) => {
    const p = placed[children.findIndex((c) => c.instanceId === id)]
    return `${p.column},${p.row}`
  }

  it("lets a small tile be shown below a wide one at two columns", () => {
    const board = [sized("a", 3), sized("c", 1), sized("b", 2)]

    const shown = placementsInOrder(board, ["a", "b", "c"], 2)
    expect(["a", "b", "c"].map((id) => at(board, shown, id))).toEqual(["0,0", "0,1", "0,2"])
  })

  it("stores the dense four column pack and the order it reads in", () => {
    const board = [sized("a", 3), sized("b", 2), sized("c", 1)]

    const settled = settleOrder(board, ["a", "b", "c"])

    expect(settled.order).toEqual(["a", "c", "b"])
    expect(settled.cells).toEqual([{ column: 0, row: 0, columnSpan: 3, rowSpan: 1 }, { column: 3, row: 0, columnSpan: 1, rowSpan: 1 }, { column: 0, row: 1, columnSpan: 2, rowSpan: 1 }])
  })

  it("never stores a hole, whatever order a narrow drag asked for", () => {
    // A 2x1, a 1x1 and a 4x1: dropping the small one below the wide one at two columns.
    const board = [sized("a", 2), sized("b", 4), sized("c", 1)]

    const settled = settleOrder(board, ["a", "b", "c"])
    const laid = computePlacements(stored(board, settled), 4, -1)

    expect(settled.order).toEqual(["a", "c", "b"])
    expect(laid.map((p) => `${p.column},${p.row}`)).toEqual(["0,0", "2,0", "0,1"])
  })

  it("stores what the widest grid shows, and is stable, for any order of mixed sizes", () => {
    let seed = 7
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    for (let round = 0; round < 200; round++) {
      const board = Array.from({ length: 2 + next(7) }, (_, i) => sized(String(i), 1 + next(4), 1 + (next(4) === 0 ? 1 : 0)))
      const order = board.map((c) => c.instanceId).sort(() => next(3) - 1)
      const settled = settleOrder(board, order)
      const shown = placementsInOrder(board, order, 4)
      const again = computePlacements(stored(board, settled), 4, -1)
      expect(again).toEqual(settled.order.map((id) => shown[board.findIndex((c) => c.instanceId === id)]))
      expect(settleOrder(stored(board, settled), settled.order).order).toEqual(settled.order)
    }
  })
})
