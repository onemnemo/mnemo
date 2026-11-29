export type AlignOp =
  | "left"
  | "centerHorizontal"
  | "right"
  | "top"
  | "middleVertical"
  | "bottom"
  | "distributeHorizontal"
  | "distributeVertical"

export interface AlignBox {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface AlignMove {
  readonly id: string
  readonly x: number
  readonly y: number
}

const EPSILON = 1e-6

export const ALIGN_MIN = 2

export const DISTRIBUTE_MIN = 3

export function computeAlign(op: AlignOp, boxes: readonly AlignBox[]): AlignMove[] {
  if (boxes.length < ALIGN_MIN) {
    return []
  }

  switch (op) {
    case "left": {
      const edge = min(boxes, (box) => box.x)
      return alignHorizontal(boxes, () => edge)
    }
    case "right": {
      const edge = max(boxes, (box) => box.x + box.width)
      return alignHorizontal(boxes, (box) => edge - box.width)
    }
    case "centerHorizontal": {
      const centre = (min(boxes, (box) => box.x) + max(boxes, (box) => box.x + box.width)) / 2
      return alignHorizontal(boxes, (box) => centre - box.width / 2)
    }
    case "top": {
      const edge = min(boxes, (box) => box.y)
      return alignVertical(boxes, () => edge)
    }
    case "bottom": {
      const edge = max(boxes, (box) => box.y + box.height)
      return alignVertical(boxes, (box) => edge - box.height)
    }
    case "middleVertical": {
      const centre = (min(boxes, (box) => box.y) + max(boxes, (box) => box.y + box.height)) / 2
      return alignVertical(boxes, (box) => centre - box.height / 2)
    }
    case "distributeHorizontal":
      return distribute(boxes, HORIZONTAL)
    case "distributeVertical":
      return distribute(boxes, VERTICAL)
  }
}

function alignHorizontal(boxes: readonly AlignBox[], to: (box: AlignBox) => number): AlignMove[] {
  const moves: AlignMove[] = []
  for (const box of boxes) {
    const x = to(box)
    if (Math.abs(x - box.x) > EPSILON) {
      moves.push({ id: box.id, x, y: box.y })
    }
  }
  return moves
}

function alignVertical(boxes: readonly AlignBox[], to: (box: AlignBox) => number): AlignMove[] {
  const moves: AlignMove[] = []
  for (const box of boxes) {
    const y = to(box)
    if (Math.abs(y - box.y) > EPSILON) {
      moves.push({ id: box.id, x: box.x, y })
    }
  }
  return moves
}

interface Axis {
  readonly start: (box: AlignBox) => number
  readonly extent: (box: AlignBox) => number
  readonly moved: (box: AlignBox, position: number) => AlignMove
}

const HORIZONTAL: Axis = {
  start: (box) => box.x,
  extent: (box) => box.width,
  moved: (box, position) => ({ id: box.id, x: position, y: box.y }),
}

const VERTICAL: Axis = {
  start: (box) => box.y,
  extent: (box) => box.height,
  moved: (box, position) => ({ id: box.id, x: box.x, y: position }),
}

function distribute(boxes: readonly AlignBox[], axis: Axis): AlignMove[] {
  if (boxes.length < DISTRIBUTE_MIN) {
    return []
  }

  // Ties break by id. The order then does not follow the selection order.
  const sorted = [...boxes].sort((a, b) => axis.start(a) - axis.start(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const first = sorted[0]
  const last = sorted[sorted.length - 1]

  let interior = 0
  for (let i = 1; i < sorted.length - 1; i += 1) {
    interior += axis.extent(sorted[i])
  }

  const free = axis.start(last) - (axis.start(first) + axis.extent(first))
  const gap = (free - interior) / (sorted.length - 1)

  const moves: AlignMove[] = []
  let cursor = axis.start(first) + axis.extent(first)
  for (let i = 1; i < sorted.length - 1; i += 1) {
    cursor += gap
    if (Math.abs(cursor - axis.start(sorted[i])) > EPSILON) {
      moves.push(axis.moved(sorted[i], cursor))
    }
    cursor += axis.extent(sorted[i])
  }
  return moves
}

function min(boxes: readonly AlignBox[], of: (box: AlignBox) => number): number {
  let found = Infinity
  for (const box of boxes) {
    const value = of(box)
    if (value < found) found = value
  }
  return found
}

function max(boxes: readonly AlignBox[], of: (box: AlignBox) => number): number {
  let found = -Infinity
  for (const box of boxes) {
    const value = of(box)
    if (value > found) found = value
  }
  return found
}
