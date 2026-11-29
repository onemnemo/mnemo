// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'

import type { SceneEdge } from '../model/scene'
import {
  createEdgeCanvasRenderer,
  type EdgeCanvasContext,
  type EdgeCanvasSurface,
} from './edge-canvas'
import { anchorsFor, edgeShape, type ElementBox } from './edge-paths'
import { capInset } from '../scene/cap-geometry'

// jsdom has no 2D context. A recording fake stands in for one.

interface Entry {
  readonly op: string
  readonly args: readonly (number | string)[]
}

interface Recorder {
  readonly context: EdgeCanvasContext
  readonly entries: Entry[]
}

function recorder(): Recorder {
  const entries: Entry[] = []
  let strokeStyle = ''
  let fillStyle = ''
  let lineWidth = 0
  const context: EdgeCanvasContext = {
    get strokeStyle(): string {
      return strokeStyle
    },
    set strokeStyle(value: string | CanvasGradient | CanvasPattern) {
      strokeStyle = String(value)
      entries.push({ op: 'strokeStyle', args: [strokeStyle] })
    },
    get fillStyle(): string {
      return fillStyle
    },
    set fillStyle(value: string | CanvasGradient | CanvasPattern) {
      fillStyle = String(value)
      entries.push({ op: 'fillStyle', args: [fillStyle] })
    },
    get lineWidth(): number {
      return lineWidth
    },
    set lineWidth(value: number) {
      lineWidth = value
      entries.push({ op: 'lineWidth', args: [value] })
    },
    setTransform: (a, b, c, d, e, f) => {
      entries.push({ op: 'setTransform', args: [a, b, c, d, e, f] })
    },
    clearRect: (x, y, width, height) => {
      entries.push({ op: 'clearRect', args: [x, y, width, height] })
    },
    setLineDash: (segments) => {
      entries.push({ op: 'setLineDash', args: [...segments] })
    },
    beginPath: () => {
      entries.push({ op: 'beginPath', args: [] })
    },
    closePath: () => {
      entries.push({ op: 'closePath', args: [] })
    },
    fill: () => {
      entries.push({ op: 'fill', args: [] })
    },
    moveTo: (x, y) => {
      entries.push({ op: 'moveTo', args: [x, y] })
    },
    lineTo: (x, y) => {
      entries.push({ op: 'lineTo', args: [x, y] })
    },
    bezierCurveTo: (c1x, c1y, c2x, c2y, x, y) => {
      entries.push({ op: 'bezierCurveTo', args: [c1x, c1y, c2x, c2y, x, y] })
    },
    stroke: () => {
      entries.push({ op: 'stroke', args: [] })
    },
  }
  return { context, entries }
}

const SOURCE: ElementBox = { x: 0, y: 0, width: 100, height: 40 }
const TARGET: ElementBox = { x: 300, y: 100, width: 100, height: 40 }
const FAR_SOURCE: ElementBox = { x: 1000, y: 1000, width: 100, height: 40 }

const NEAR: ElementBox = { x: 104, y: 0, width: 100, height: 40 }

const BOXES: Record<string, ElementBox> = { s: SOURCE, t: TARGET, far: FAR_SOURCE, near: NEAR }

function boxOf(id: string): ElementBox | undefined {
  return BOXES[id]
}

function edge(id: string, extra: Partial<SceneEdge> = {}): SceneEdge {
  return { id, fromId: 's', toId: 't', kind: 'link', ...extra }
}

interface Harness {
  readonly entries: Entry[]
  readonly canvas: EdgeCanvasSurface
  draw(ids: readonly string[], viewport?: { x: number; y: number; zoom: number }): void
}

function mount(edges: readonly SceneEdge[], dpr = 1): Harness {
  const { context, entries } = recorder()
  const canvas: EdgeCanvasSurface = { width: 0, height: 0 }
  const renderer = createEdgeCanvasRenderer({ canvas, context, edges, boxOf })
  renderer.resize(800, 600, dpr)
  entries.length = 0
  return {
    entries,
    canvas,
    draw: (ids, viewport = { x: 0, y: 0, zoom: 1 }) => renderer.draw(viewport, ids),
  }
}

function movable() {
  const boxes: Record<string, ElementBox> = { s: SOURCE, t: TARGET }
  let reads = 0
  const { context, entries } = recorder()
  const renderer = createEdgeCanvasRenderer({
    canvas: { width: 0, height: 0 },
    context,
    edges: [edge('e1', { routing: 'straight' })],
    boxOf: (id) => {
      reads += 1
      return boxes[id]
    },
  })
  renderer.resize(800, 600, 1)
  entries.length = 0
  return {
    entries,
    renderer,
    reads: () => reads,
    moveSource: (x: number, y: number) => {
      boxes.s = { ...SOURCE, x, y }
    },
    draw: (viewport = { x: 0, y: 0, zoom: 1 }) => renderer.draw(viewport, ['e1']),
  }
}

function ops(entries: readonly Entry[], op: string): readonly Entry[] {
  return entries.filter((entry) => entry.op === op)
}

function argsOf(entries: readonly Entry[], op: string): readonly (readonly (number | string)[])[] {
  return ops(entries, op).map((entry) => entry.args)
}

describe('createEdgeCanvasRenderer geometry', () => {
  it('draws the same cubic the svg mode draws', () => {
    const stroke = edgeShape('curve', anchorsFor(SOURCE, TARGET)).stroke
    if (stroke.kind !== 'cubic') throw new Error('the default routing must be a cubic')

    const harness = mount([edge('e1')])
    harness.draw(['e1'])

    expect(argsOf(harness.entries, 'moveTo')).toEqual([[stroke.sx, stroke.sy]])
    expect(argsOf(harness.entries, 'bezierCurveTo')).toEqual([
      [stroke.c1x, stroke.c1y, stroke.c2x, stroke.c2y, stroke.tx, stroke.ty],
    ])
  })

  it('draws a straight routing as one line', () => {
    const harness = mount([edge('e1', { routing: 'straight' })])
    harness.draw(['e1'])

    expect(argsOf(harness.entries, 'moveTo')).toEqual([[100, 20]])
    expect(argsOf(harness.entries, 'lineTo')).toEqual([[300, 120]])
    expect(ops(harness.entries, 'bezierCurveTo')).toHaveLength(0)
  })

  it('draws an orthogonal routing as three axis-aligned segments', () => {
    const harness = mount([edge('e1', { routing: 'orthogonal' })])
    harness.draw(['e1'])

    expect(argsOf(harness.entries, 'moveTo')).toEqual([[100, 20]])
    expect(argsOf(harness.entries, 'lineTo')).toEqual([
      [200, 20],
      [200, 120],
      [300, 120],
    ])
  })

  it('reads live boxes rather than the coordinates the fixture was built with', () => {
    const { entries, moveSource, draw } = movable()
    moveSource(50, 25)
    draw()
    expect(argsOf(entries, 'moveTo')).toEqual([[150, 45]])
  })
})

describe('createEdgeCanvasRenderer geometry cache', () => {
  it('does not re-read endpoint boxes on a redraw, which is what makes a pan cheap', () => {
    const { reads, draw } = movable()
    draw()
    const afterFirst = reads()
    for (let i = 0; i < 10; i++) draw({ x: i * 10, y: 0, zoom: 1 })
    expect(reads()).toBe(afterFirst)
  })

  it('keeps drawing the old curve until the mover is invalidated', () => {
    const { entries, moveSource, draw } = movable()
    draw()
    moveSource(50, 25)
    entries.length = 0
    draw()
    expect(argsOf(entries, 'moveTo')).toEqual([[100, 20]])
  })

  it('picks up the new position once that edge is invalidated', () => {
    const { entries, moveSource, draw, renderer } = movable()
    draw()
    moveSource(50, 25)
    renderer.invalidate(['e1'])
    entries.length = 0
    draw()
    expect(argsOf(entries, 'moveTo')).toEqual([[150, 45]])
  })

  it('invalidates only the edges named, leaving the rest cached', () => {
    const { reads, renderer, draw } = movable()
    draw()
    const afterFirst = reads()
    renderer.invalidate(['not-this-one'])
    draw()
    expect(reads()).toBe(afterFirst)
  })

  it('drops everything on invalidateAll, for a relayout that moved the whole document', () => {
    const { entries, moveSource, draw, renderer } = movable()
    draw()
    moveSource(50, 25)
    renderer.invalidateAll()
    entries.length = 0
    draw()
    expect(argsOf(entries, 'moveTo')).toEqual([[150, 45]])
  })
})

describe('createEdgeCanvasRenderer strokes', () => {
  it('strokes a hierarchy edge in the hierarchy colour and width, undashed', () => {
    const harness = mount([edge('e1', { kind: 'hierarchy' })])
    harness.draw(['e1'])

    expect(argsOf(harness.entries, 'strokeStyle')).toEqual([['#4a5162']])
    expect(argsOf(harness.entries, 'lineWidth')).toEqual([[1.25]])
    expect(argsOf(harness.entries, 'setLineDash')).toEqual([[]])
  })

  it('falls back to the link colour and width when the edge names neither', () => {
    const harness = mount([edge('e1')])
    harness.draw(['e1'])

    expect(argsOf(harness.entries, 'strokeStyle')).toEqual([['#7b869c']])
    expect(argsOf(harness.entries, 'lineWidth')).toEqual([[1.5]])
  })

  it("uses a link edge's own colour and thickness", () => {
    const harness = mount([edge('e1', { color: '#ff0044', thickness: 3 })])
    harness.draw(['e1'])

    expect(argsOf(harness.entries, 'strokeStyle')).toEqual([['#ff0044']])
    expect(argsOf(harness.entries, 'lineWidth')).toEqual([[3]])
  })

  it('dashes and dots to the same pattern the svg mode uses', () => {
    const dashed = mount([edge('e1', { lineStyle: 'dashed' })])
    dashed.draw(['e1'])
    expect(argsOf(dashed.entries, 'setLineDash')).toEqual([[6, 4]])

    const dotted = mount([edge('e1', { lineStyle: 'dotted' })])
    dotted.draw(['e1'])
    expect(argsOf(dotted.entries, 'setLineDash')).toEqual([[1, 4]])
  })

  it('leaves solid and double undashed', () => {
    for (const lineStyle of ['solid', 'double'] as const) {
      const harness = mount([edge('e1', { lineStyle })])
      harness.draw(['e1'])
      expect(argsOf(harness.entries, 'setLineDash')).toEqual([[]])
    }
  })

  it('batches edges that share a style into one stroke and splits when it changes', () => {
    const same = mount([edge('a', { kind: 'hierarchy' }), edge('b', { kind: 'hierarchy' })])
    same.draw(['a', 'b'])
    expect(ops(same.entries, 'beginPath')).toHaveLength(1)
    expect(ops(same.entries, 'stroke')).toHaveLength(1)
    expect(ops(same.entries, 'moveTo')).toHaveLength(2)

    const mixed = mount([edge('a', { kind: 'hierarchy' }), edge('b', { lineStyle: 'dashed' })])
    mixed.draw(['a', 'b'])
    expect(ops(mixed.entries, 'stroke')).toHaveLength(2)
    expect(argsOf(mixed.entries, 'strokeStyle')).toEqual([['#4a5162'], ['#7b869c']])
  })
})

describe('createEdgeCanvasRenderer camera and backing store', () => {
  it('scales the backing store by the device pixel ratio', () => {
    const harness = mount([edge('e1')], 2)
    expect(harness.canvas.width).toBe(1600)
    expect(harness.canvas.height).toBe(1200)
  })

  it('folds the ratio into the camera, so a canvas unit is one css pixel at zoom 1', () => {
    const harness = mount([edge('e1')], 2)
    harness.draw(['e1'], { x: 10, y: 20, zoom: 0.5 })

    expect(argsOf(harness.entries, 'setTransform')).toEqual([
      [1, 0, 0, 1, 0, 0],
      [1, 0, 0, 1, -10, -20],
    ])
    expect(argsOf(harness.entries, 'clearRect')).toEqual([[0, 0, 1600, 1200]])
  })

  it('does not reset the backing store when nothing about the surface changed', () => {
    const { context } = recorder()
    const canvas: EdgeCanvasSurface = { width: 0, height: 0 }
    const renderer = createEdgeCanvasRenderer({ canvas, context, edges: [edge('e1')], boxOf })

    renderer.resize(800, 600, 2)
    canvas.width = 7
    renderer.resize(800, 600, 2)
    expect(canvas.width).toBe(7)

    renderer.resize(801, 600, 2)
    expect(canvas.width).toBe(1602)
  })
})

describe('createEdgeCanvasRenderer draw list', () => {
  it('touches only the edges it was given', () => {
    const harness = mount([
      edge('a', { routing: 'straight' }),
      edge('b', { routing: 'straight', fromId: 'far' }),
      edge('c', { routing: 'straight' }),
    ])
    harness.draw(['b'])

    expect(argsOf(harness.entries, 'moveTo')).toEqual([[1050, 1000]])
  })

  it('skips an id it does not know and an edge whose endpoint has no box', () => {
    const harness = mount([edge('a', { routing: 'straight', toId: 'ghost' })])
    harness.draw(['a', 'nonexistent'])

    expect(ops(harness.entries, 'moveTo')).toHaveLength(0)
    expect(ops(harness.entries, 'stroke')).toHaveLength(0)
    expect(ops(harness.entries, 'clearRect')).toHaveLength(1)
  })
})

describe('createEdgeCanvasRenderer ribbons', () => {
  it('fills a branch that tapers rather than stroking it', () => {
    const harness = mount([edge('e1', { kind: 'hierarchy', fromWidth: 7, toWidth: 2.4 })])
    harness.draw(['e1'])

    expect(ops(harness.entries, 'fill')).toHaveLength(1)
    expect(ops(harness.entries, 'stroke')).toHaveLength(0)
    expect(ops(harness.entries, 'bezierCurveTo')).toHaveLength(2)
    expect(ops(harness.entries, 'closePath')).toHaveLength(1)
  })

  it('colours a ribbon through fillStyle, since strokeStyle would not paint it', () => {
    const harness = mount([edge('e1', { kind: 'hierarchy', fromWidth: 7, toWidth: 2.4, color: '#aa5533' })])
    harness.draw(['e1'])

    expect(argsOf(harness.entries, 'fillStyle')).toEqual([['#aa5533']])
  })

  it('strokes a branch whose ends weigh the same', () => {
    const harness = mount([edge('e1', { kind: 'hierarchy', fromWidth: 3, toWidth: 3 })])
    harness.draw(['e1'])

    expect(ops(harness.entries, 'stroke')).toHaveLength(1)
    expect(ops(harness.entries, 'fill')).toHaveLength(0)
  })

  it('never batches a filled ribbon into a stroked path', () => {
    const harness = mount([
      edge('a', { kind: 'hierarchy', fromWidth: 7, toWidth: 2.4, color: '#aa5533' }),
      edge('b', { color: '#aa5533' }),
    ])
    harness.draw(['a', 'b'])

    expect(ops(harness.entries, 'fill')).toHaveLength(1)
    expect(ops(harness.entries, 'stroke')).toHaveLength(1)
    expect(ops(harness.entries, 'beginPath')).toHaveLength(2)
  })
})

describe('arrow and dot caps', () => {
  it('draws nothing extra for an edge that asked for neither', () => {
    const h = mount([edge('e1')])
    h.draw(['e1'])

    expect(h.entries.filter((e) => e.op === 'fill')).toHaveLength(0)
  })

  it('fills a triangle at the end when the edge ends in an arrow', () => {
    const h = mount([edge('e1', { endCap: 'arrow' })])
    h.draw(['e1'])

    const fills = h.entries.filter((e) => e.op === 'fill')
    expect(fills).toHaveLength(1)
    const after = h.entries.slice(h.entries.indexOf(fills[0]) - 5)
    expect(after.filter((e) => e.op === 'lineTo')).toHaveLength(2)
    expect(after.some((e) => e.op === 'closePath')).toBe(true)
  })

  it('puts the arrow where the line actually ends', () => {
    const h = mount([edge('e1', { endCap: 'arrow' })])
    h.draw(['e1'])

    const anchors = anchorsFor(SOURCE, TARGET)
    const tip = h.entries.filter((e) => e.op === 'moveTo').at(-1)!
    expect(tip.args[0]).toBeCloseTo(anchors.tx, 6)
    expect(tip.args[1]).toBeCloseTo(anchors.ty, 6)
  })

  it('stops the stroke under the arrowhead instead of running it on to the tip', () => {
    const h = mount([edge('e1', { endCap: 'arrow', lineStyle: 'dashed' })])
    h.draw(['e1'])

    const anchors = anchorsFor(SOURCE, TARGET)
    const curve = h.entries.find((e) => e.op === 'bezierCurveTo')!
    const [x, y] = curve.args.slice(4) as number[]
    expect(Math.hypot(anchors.tx - x, anchors.ty - y)).toBeCloseTo(capInset('arrow', 1.5), 6)
  })

  it('puts a start arrow on the line\'s start, pointing back out of it', () => {
    const h = mount([edge('e1', { startCap: 'arrow' })])
    h.draw(['e1'])

    const anchors = anchorsFor(SOURCE, TARGET)
    const tip = h.entries.filter((e) => e.op === 'moveTo').at(-1)!
    const base = h.entries.filter((e) => e.op === 'lineTo').slice(-2)
    expect(tip.args[0]).toBeCloseTo(anchors.sx, 6)
    expect(tip.args[1]).toBeCloseTo(anchors.sy, 6)
    expect(((base[0].args[0] as number) + (base[1].args[0] as number)) / 2).toBeGreaterThan(anchors.sx)
  })

  it('traces no stroke for a line its two heads cover, only the heads', () => {
    const h = mount([edge('e1', { fromId: 's', toId: 'near', routing: 'straight', startCap: 'arrow', endCap: 'arrow' })])
    h.draw(['e1'])

    expect(h.entries.filter((e) => e.op === 'moveTo')).toHaveLength(2)
    expect(h.entries.filter((e) => e.op === 'lineTo')).toHaveLength(4)
  })

  it('points the arrow along the curve rather than along the chord', () => {
    const h = mount([edge('e1', { endCap: 'arrow' })])
    h.draw(['e1'])

    const moves = h.entries.filter((e) => e.op === 'moveTo')
    const tip = moves.at(-1)!
    const base = h.entries.filter((e) => e.op === 'lineTo').slice(-2)
    const midX = ((base[0].args[0] as number) + (base[1].args[0] as number)) / 2
    const midY = ((base[0].args[1] as number) + (base[1].args[1] as number)) / 2
    expect(midX).toBeLessThan(tip.args[0] as number)
    expect(midY).toBeCloseTo(tip.args[1] as number, 6)
  })

  it('draws both ends when both were asked for', () => {
    const h = mount([edge('e1', { startCap: 'dot', endCap: 'arrow' })])
    h.draw(['e1'])

    expect(h.entries.filter((e) => e.op === 'closePath').length).toBeGreaterThanOrEqual(2)
  })

  it('never caps a ribbon, which states its own direction by tapering', () => {
    const h = mount([edge('e1', { kind: 'hierarchy', endCap: 'arrow', fromWidth: 7, toWidth: 2 })])
    h.draw(['e1'])

    expect(h.entries.filter((e) => e.op === 'fill')).toHaveLength(1)
    expect(h.entries.filter((e) => e.op === 'moveTo')).toHaveLength(1)
  })

  it('holds caps back to one pass, so a capped edge does not split the stroke batch', () => {
    const h = mount([
      edge('e1', { endCap: 'arrow' }),
      edge('e2', { fromId: 's', toId: 't' }),
    ])
    h.draw(['e1', 'e2'])

    expect(h.entries.filter((e) => e.op === 'stroke')).toHaveLength(1)
    const strokeAt = h.entries.findIndex((e) => e.op === 'stroke')
    const fillAt = h.entries.findIndex((e) => e.op === 'fill')
    expect(fillAt).toBeGreaterThan(strokeAt)
  })
})
