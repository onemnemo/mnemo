import { describe, expect, it } from "vitest"

import { freeCells } from "./hints"
import type { WidgetPlacement } from "./engine"

function p(column: number, row: number, columnSpan: number, rowSpan: number): WidgetPlacement {
  return { column, row, columnSpan, rowSpan }
}

describe("freeCells", () => {
  it("reports grid coordinates, which is what a CSS-sized board positions from", () => {
    expect(freeCells([p(0, 0, 2, 1)], 2)).toEqual([
      { column: 0, row: 1 },
      { column: 1, row: 1 },
    ])
  })
})
