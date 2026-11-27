import { describe, expect, it } from "vitest"

import type { MindmapDocument, MindmapEdge, MindmapElement } from "../model/document"
import { analyzeHierarchy } from "../scene/hierarchy"
import {
  captureAnchor,
  captureSelection,
  copyShortfall,
  EMPTY_CAPTURE,
  footprintOf,
  heldCopy,
  holdCopy,
  offsetPlacement,
  pastedSelection,
  topLevelIds,
  translated,
  unpinned,
} from "./clipboard"

const node = (id: string, over: Partial<MindmapElement> = {}): MindmapElement => ({
  id,
  kind: "node",
  content: { $type: "text", text: id },
  ...over,
})

const link = (from: string, to: string): MindmapEdge => ({
  id: `${from}-${to}`,
  fromId: from,
  toId: to,
  kind: "hierarchy",
})

const doc = (elements: MindmapElement[], edges: MindmapEdge[]): MindmapDocument => ({ id: "m", elements, edges })

/** r > a > deep, r > b, and a shape sitting beside all of it. */
const TREE = doc(
  [
    node("r"),
    node("a"),
    node("deep"),
    node("b"),
    { id: "s", kind: "shape", content: { $type: "shape", shape: "rect" } },
  ],
  [link("r", "a"), link("a", "deep"), link("r", "b")],
)

const H = analyzeHierarchy(TREE)

describe("what a selection can carry off", () => {
  it("takes a node's children with it, nested the way they hang", () => {
    const { specs } = captureSelection(TREE, H, ["r"])

    expect(specs).toEqual([
      {
        content: { $type: "text", text: "r" },
        ref: "n0",
        c: [
          { content: { $type: "text", text: "a" }, c: [{ content: { $type: "text", text: "deep" } }] },
          { content: { $type: "text", text: "b" } },
        ],
      },
    ])
  })

  it("carries no id, so what lands is a copy and not the same node again", () => {
    const { specs } = captureSelection(TREE, H, ["a"])

    expect(Object.keys(specs[0]!).sort()).toEqual(["c", "content", "ref"])
    expect(specs[0]).not.toHaveProperty("id")
    expect(Object.keys(specs[0]!.c![0]!).sort()).toEqual(["content"])
    expect(specs[0]!.c![0]).not.toHaveProperty("id")
  })

  it("carries each node's style override, nested children included", () => {
    const styled = doc(
      [
        node("r", { style: { fill: "#111", nodeShape: "pill" } }),
        node("a", { style: { textColor: "#222", icon: "star" } }),
        node("deep", { style: {} }),
        node("b"),
      ],
      [link("r", "a"), link("a", "deep"), link("r", "b")],
    )
    const { specs } = captureSelection(styled, analyzeHierarchy(styled), ["r"])

    expect(specs[0]!.style).toEqual({ fill: "#111", nodeShape: "pill" })
    expect(specs[0]!.c![0]!.style).toEqual({ textColor: "#222", icon: "star" })
    expect(specs[0]!.c![0]!.c![0]).not.toHaveProperty("style")
    expect(specs[0]!.c![1]).not.toHaveProperty("style")
  })

  it("copies a style rather than sharing it with the document", () => {
    const styled = doc([node("r", { style: { fill: "#111" } })], [])
    const { specs } = captureSelection(styled, analyzeHierarchy(styled), ["r"])

    expect(specs[0]!.style).not.toBe(styled.elements![0]!.style)
  })

  it("gives a ref to each selected node at any depth and to nothing else", () => {
    const { specs } = captureSelection(TREE, H, ["r", "deep"])

    expect(specs[0]!.ref).toBeDefined()
    expect(specs[0]!.c![0]).not.toHaveProperty("ref")
    expect(specs[0]!.c![0]!.c![0]!.ref).toBeDefined()
    expect(specs[0]!.c![1]).not.toHaveProperty("ref")
  })

  it("gives a parent and two of its children refs and not the other child", () => {
    const { specs } = captureSelection(TREE, H, ["r", "a", "b"])

    expect(specs[0]!.ref).toBeDefined()
    expect(specs[0]!.c![0]!.ref).toBeDefined()
    expect(specs[0]!.c![0]!.c![0]).not.toHaveProperty("ref")
    expect(specs[0]!.c![1]!.ref).toBeDefined()
  })

  it("gives refs only to the tops when only tops were selected", () => {
    const { specs } = captureSelection(TREE, H, ["a", "b"])

    expect(specs.map((spec) => spec.ref)).toEqual(["n0", "n1"])
    expect(specs[0]!.c![0]).not.toHaveProperty("ref")
  })

  it("never repeats a ref within one capture", () => {
    const { specs } = captureSelection(TREE, H, ["r", "a", "deep", "b"])
    const refs: string[] = []
    const walk = (spec: (typeof specs)[number]) => {
      if (spec.ref) refs.push(spec.ref)
      spec.c?.forEach(walk)
    }
    specs.forEach(walk)

    expect(refs).toHaveLength(4)
    expect(new Set(refs).size).toBe(4)
  })

  it("keeps refs and styles at every depth through a paste and a duplicate", () => {
    const styled = doc(
      [node("r", { style: { fill: "#111" } }), node("a", { style: { icon: "star" } }), node("deep", { style: { textColor: "#222" } })],
      [link("r", "a"), link("a", "deep")],
    )
    const { specs } = captureSelection(styled, analyzeHierarchy(styled), ["r", "deep"], () => ({ x: 1, y: 2 }))
    const shape = (list: typeof specs): unknown => ({
      top: [list[0]!.ref, list[0]!.style],
      mid: [list[0]!.c![0]!.ref, list[0]!.c![0]!.style],
      deep: [list[0]!.c![0]!.c![0]!.ref, list[0]!.c![0]!.c![0]!.style],
    })

    expect(shape(unpinned(translated(specs, 10, 10), true))).toEqual(shape(specs))
    expect(shape(unpinned([specs[0]!], true))).toEqual(shape(specs))
  })

  it("drops a child that an ancestor in the same selection already brings", () => {
    const { ids, specs } = captureSelection(TREE, H, ["r", "a", "deep"])

    expect(ids).toEqual(["r"])
    expect(specs).toHaveLength(1)
  })

  it("keeps two branches that hold neither the other", () => {
    const { ids } = captureSelection(TREE, H, ["a", "b"])

    expect(ids).toEqual(["a", "b"])
  })

  it("leaves behind what add cannot plant, since a spec only ever describes a node", () => {
    const { ids } = captureSelection(TREE, H, ["s", "b"])

    expect(ids).toEqual(["b"])
  })

  it("carries nothing at all out of a selection of no nodes", () => {
    expect(captureSelection(TREE, H, ["s"])).toEqual({ ids: [], specs: [], links: [] })
  })

  it("gives a copy no coordinates when it is not told where to put it", () => {
    const { specs } = captureSelection(TREE, H, ["a"])

    expect(specs[0]).not.toHaveProperty("xy")
  })

  it("pins every node of a copy when it is, deep ones included", () => {
    const { specs } = captureSelection(TREE, H, ["a"], (id) => ({ x: id === "a" ? 10 : 30, y: 20 }))

    expect(specs[0]!.xy).toEqual([10, 20])
    expect(specs[0]!.c![0]!.xy).toEqual([30, 20])
  })
})

describe("what a copy has to say about what it left behind", () => {
  it("says nothing when every selected element is a node", () => {
    const ids = ["a", "b"]
    expect(copyShortfall(H, ids, captureSelection(TREE, H, ids))).toBe("none")
  })

  it("says only the nodes came along when a shape was selected with them", () => {
    const ids = ["a", "s"]
    expect(copyShortfall(H, ids, captureSelection(TREE, H, ids))).toBe("nodes-only")
  })

  it("says nothing could be copied when only a connector was selected", () => {
    expect(copyShortfall(H, [], captureSelection(TREE, H, []), 1)).toBe("nothing")
  })

  it("says only the nodes came along when a connector was selected with them", () => {
    const ids = ["a", "b"]
    expect(copyShortfall(H, ids, captureSelection(TREE, H, ids), 1)).toBe("nodes-only")
  })

  it("says nothing could be copied when only a shape was selected", () => {
    const ids = ["s"]
    expect(copyShortfall(H, ids, captureSelection(TREE, H, ids))).toBe("nothing")
  })

  it("stays quiet about an empty selection", () => {
    expect(copyShortfall(H, [], captureSelection(TREE, H, []))).toBe("none")
  })
})

describe("which of the selected are the top of it", () => {
  it("is all of them when none holds another", () => {
    expect(topLevelIds(H, ["a", "b"])).toEqual(["a", "b"])
  })

  it("is the ancestor when one is under the other, however far down", () => {
    expect(topLevelIds(H, ["deep", "r"])).toEqual(["r"])
  })

  it("keeps the order it was given, so a paste reads the way the map does", () => {
    expect(topLevelIds(H, ["b", "a"])).toEqual(["b", "a"])
  })
})

describe("where a duplicate lands", () => {
  const drawn = [{ id: "a", x: 100, y: 50 }]
  const stored = doc([node("a", { x: 7, y: 7 }), node("hidden", { x: 200, y: 90 })], [])

  it("steps off where the node is drawn, not where it was last stored", () => {
    expect(offsetPlacement(stored, drawn, 48, 48)("a")).toEqual({ x: 148, y: 98 })
  })

  it("falls back to the stored pair for a node inside a collapse, which is drawn nowhere", () => {
    expect(offsetPlacement(stored, drawn, 48, 48)("hidden")).toEqual({ x: 248, y: 138 })
  })

  it("has no answer for a node it has never seen, so that one is laid out instead", () => {
    expect(offsetPlacement(stored, drawn, 48, 48)("ghost")).toBeUndefined()
  })
})

describe("the lines inside a copy", () => {
  const LINED = doc(
    [node("p"), node("c"), node("d")],
    [
      { ...link("p", "c"), style: { line: "dashed", color: "palette.2" }, label: "via" },
      { ...link("c", "d"), style: {} },
    ],
  )
  const [top] = captureSelection(LINED, analyzeHierarchy(LINED), ["p"]).specs

  it("keeps the style and label of the line to each copied child", () => {
    expect(top.c?.[0].edge_style).toEqual({ line: "dashed", color: "palette.2" })
    expect(top.c?.[0].edge_label).toBe("via")
  })

  it("leaves out a line with nothing stored on it", () => {
    expect(top.c?.[0].c?.[0].edge_style).toBeUndefined()
    expect(top.c?.[0].c?.[0].edge_label).toBeUndefined()
  })

  it("gives the copied node itself no line, since its parent is wherever it is pasted", () => {
    expect(top.edge_style).toBeUndefined()
  })

  it("takes the drawn colour of each line when it is given one", () => {
    const looks = { c: { style: {}, lineColor: "palette.4" }, d: { style: {}, lineColor: "palette.4" } }
    const [drawn] = captureSelection(LINED, analyzeHierarchy(LINED), ["p"], undefined, (id) => looks[id as "c" | "d"]).specs
    expect(drawn.c?.[0].edge_style).toEqual({ line: "dashed", color: "palette.4" })
    expect(drawn.c?.[0].c?.[0].edge_style).toEqual({ color: "palette.4" })
  })
})

describe("moving a copy to where it was asked for", () => {
  /** A branch drawn as a shape: the child sits above and left of its parent. */
  const SHAPED = doc(
    [node("p", { x: 100, y: 100 }), node("c", { x: 40, y: 60 })],
    [link("p", "c")],
  )
  const placed = captureSelection(SHAPED, analyzeHierarchy(SHAPED), ["p"], (id) =>
    id === "p" ? { x: 100, y: 100 } : { x: 40, y: 60 },
  ).specs

  it("measures from the copied node, not from a child drawn above or left of it", () => {
    expect(captureAnchor(placed)).toEqual({ x: 100, y: 100 })
  })

  it("has no anchor when nothing in it was placed", () => {
    expect(captureAnchor(captureSelection(TREE, H, ["r"]).specs)).toBeNull()
  })

  it("keeps the shape of the branch, moving every node by the same step", () => {
    const moved = translated(placed, 10, -5)
    expect(moved[0].xy).toEqual([110, 95])
    expect(moved[0].c?.[0].xy).toEqual([50, 55])
  })

  it("leaves the copy it was given alone", () => {
    translated(placed, 1000, 1000)
    expect(placed[0].xy).toEqual([100, 100])
  })

  it("lands the copied node exactly where a paste asks for, with its child kept beside it", () => {
    const anchor = captureAnchor(placed)!
    const moved = translated(placed, 300 - anchor.x, 400 - anchor.y)
    expect(moved[0].xy).toEqual([300, 400])
    expect(moved[0].c?.[0].xy).toEqual([240, 360])
  })
})

describe("which of a copy's coordinates were chosen and which were guessed", () => {
  const SHAPED = doc([node("p", { x: 100, y: 100 }), node("c", { x: 40, y: 60 })], [link("p", "c")])
  const placed = captureSelection(SHAPED, analyzeHierarchy(SHAPED), ["p"], (id) =>
    id === "p" ? { x: 100, y: 100 } : { x: 40, y: 60 },
  ).specs

  it("marks the inside of a copy as a guess, since it is the shape it came from", () => {
    expect(unpinned(placed, false)[0]!.c![0]!.pin).toBe(false)
  })

  it("leaves the top alone when the copy is put down on open canvas", () => {
    expect(unpinned(placed, false)[0]).not.toHaveProperty("pin")
  })

  it("marks the top too when the copy goes into a tree, which the tree then lays out", () => {
    expect(unpinned(placed)[0]!.pin).toBe(false)
  })

  it("says nothing about a node that was never placed", () => {
    expect(unpinned(captureSelection(TREE, H, ["a"]).specs)[0]).not.toHaveProperty("pin")
  })

  it("leaves the copy it was given alone", () => {
    unpinned(placed)
    expect(placed[0]).not.toHaveProperty("pin")
    expect(placed[0]!.c![0]).not.toHaveProperty("pin")
  })
})

describe("link lines inside a copy", () => {
  /** r > a, r > b, a free line from a to b, and one from b out to a node outside the copy. */
  const LINKED = doc(
    [node("r"), node("a"), node("b"), node("out")],
    [
      link("r", "a"),
      link("r", "b"),
      { id: "ab", fromId: "a", toId: "b", kind: "link", label: "see", style: { line: "dashed" } },
      { id: "bo", fromId: "b", toId: "out", kind: "link" },
    ],
  )
  const LH = analyzeHierarchy(LINKED)

  it("carries a line whose two ends are both copied, with its label and style", () => {
    const { specs, links } = captureSelection(LINKED, LH, ["r"])

    const [a, b] = specs[0]!.c!
    expect(links).toEqual([{ a: a!.ref, b: b!.ref, label: "see", style: { line: "dashed" } }])
  })

  it("leaves out a line to a node the copy does not hold", () => {
    expect(captureSelection(LINKED, LH, ["b"]).links).toEqual([])
  })

  it("names an unselected end with a ref a paste does not select", () => {
    const { specs } = captureSelection(LINKED, LH, ["r"])

    expect(specs[0]!.ref).toBe("n0")
    expect(specs[0]!.c!.map((child) => child.ref)).toEqual(["l1", "l2"])
    expect(pastedSelection({ n0: "x", l1: "y", l2: "z" })).toEqual(["x"])
  })

  it("names a selected end with the ref it already has", () => {
    const { specs, links } = captureSelection(LINKED, LH, ["a", "b"])

    expect(specs.map((spec) => spec.ref)).toEqual(["n0", "n1"])
    expect(links).toEqual([{ a: "n0", b: "n1", label: "see", style: { line: "dashed" } }])
  })
})

describe("collapsed branches inside a copy", () => {
  const FOLDED = doc([node("r"), node("a", { collapsed: true }), node("deep")], [link("r", "a"), link("a", "deep")])

  it("keeps a collapsed node collapsed, with its hidden children still in the copy", () => {
    const { specs } = captureSelection(FOLDED, analyzeHierarchy(FOLDED), ["r"])

    expect(specs[0]).not.toHaveProperty("collapsed")
    expect(specs[0]!.c![0]!.collapsed).toBe(true)
    expect(specs[0]!.c![0]!.c![0]!.content).toEqual({ $type: "text", text: "deep" })
  })
})

describe("what is held", () => {
  it("keeps the last copy whole until another replaces it", () => {
    const size = { width: 80, height: 30 }
    holdCopy({ specs: [{ ref: "n0" }], links: [], size, footprint: [{ x: 1, y: 2, width: 80, height: 30 }] })

    expect(heldCopy().specs).toHaveLength(1)
    expect(heldCopy().size).toEqual(size)
    expect(heldCopy().footprint).toHaveLength(1)
    expect(EMPTY_CAPTURE.specs).toEqual([])
  })

  it("lists the boxes of each copied node and of everything under it", () => {
    const hierarchy = analyzeHierarchy(TREE)
    const box = (x: number) => ({ x, y: 0, width: 10, height: 10 })
    const boxes = new Map([["a", box(1)], ["deep", box(2)], ["b", box(3)]])

    expect(footprintOf(["a"], hierarchy, boxes)).toEqual([box(1), box(2)])
    expect(footprintOf(["b", "a"], hierarchy, boxes)).toEqual([box(3), box(1), box(2)])
  })
})
