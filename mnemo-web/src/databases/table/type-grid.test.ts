import { describe, expect, it } from "vitest"

import { nextInColumns } from "./type-grid"

const walk = (step: 1 | -1, count: number, columns: number) => {
  const seen: number[] = []
  let at = -1
  for (let round = 0; round < count + 1; round++) seen.push((at = nextInColumns(at, step, count, columns)))
  return seen
}

describe("nextInColumns", () => {
  it("goes down each column in turn and starts again, with a last row that is not full", () => {
    expect(walk(1, 5, 2)).toEqual([0, 2, 4, 1, 3, 0])
  })

  it("goes up from the last item of the last column", () => {
    expect(walk(-1, 5, 2)).toEqual([3, 1, 4, 2, 0, 3])
  })

  it("has nowhere to go in an empty grid", () => {
    expect(nextInColumns(-1, 1, 0, 2)).toBe(-1)
  })
})
