import { describe, expect, it } from "vitest"

import type { MindmapDocument, MindmapEdge, MindmapElement } from "../model/document"
import type { Scene, SceneElement } from "../model/scene"
import { buildOutline } from "./build-outline"

const node = (id: string, text: string, over: Partial<MindmapElement> = {}): MindmapElement => ({
  id,
  kind: "node",
  content: { $type: "text", text },
  ...over,
})

const link = (from: string, to: string): MindmapEdge => ({ id: `${from}-${to}`, fromId: from, toId: to, kind: "hierarchy" })

const doc = (elements: MindmapElement[], edges: MindmapEdge[], title = "Memory"): MindmapDocument => ({
  id: "m",
  title,
  elements,
  edges,
})

function drawn(id: string, over: Partial<SceneElement> = {}): SceneElement {
  return { id, stroke: undefined, branchColor: undefined, icon: undefined, ...over } as unknown as SceneElement
}

const scene = (elements: SceneElement[]): Scene => ({ id: "m", elements, edges: [], background: "plain" })

describe("buildOutline", () => {
  const document = doc(
    [node("r", "Root"), node("a", "Sensory\nvisual input"), node("b", "Iconic"), node("c", "Working")],
    [link("r", "a"), link("a", "b"), link("r", "c")],
  )

  it("lists the topics in tree order with their depth", () => {
    const outline = buildOutline(document, null)
    expect(outline.topics.map((topic) => [topic.title, topic.depth])).toEqual([
      ["Sensory", 0],
      ["Iconic", 1],
      ["Working", 0],
    ])
  })

  it("reads a label's second line as a note", () => {
    const [first] = buildOutline(document, null).topics
    expect(first.note).toBe("visual input")
  })

  it("counts every node and takes the title from the map", () => {
    const outline = buildOutline(document, null)
    expect(outline.count).toBe(4)
    expect(outline.title).toBe("Memory")
  })

  it("falls back to the root's text when the map has no title", () => {
    expect(buildOutline({ ...document, title: "" }, null).title).toBe("Root")
  })

  it("gives each branch the colour it is drawn in and lets a hidden node inherit", () => {
    const outline = buildOutline(
      document,
      scene([drawn("a", { branchColor: "red" }), drawn("c", { stroke: "blue" })]),
    )
    expect(outline.topics.map((topic) => topic.color)).toEqual(["red", "red", "blue"])
  })

  it("names a reference by what it points at", () => {
    const withRef = doc(
      [node("r", "Root"), { id: "n", kind: "node", content: { $type: "note", noteId: "x1" } }],
      [link("r", "n")],
    )
    const refs = new Map([["note:x1", { label: "Sleep notes" }]])
    expect(buildOutline(withRef, null, refs).topics[0].title).toBe("Sleep notes")
  })

  it("keeps a second root as a topic of its own", () => {
    const forest = doc([node("r", "Root"), node("s", "Stray"), node("k", "Kid")], [link("s", "k")])
    expect(buildOutline(forest, null).topics.map((topic) => [topic.title, topic.depth])).toEqual([
      ["Stray", 0],
      ["Kid", 1],
    ])
  })

  it("is empty for a map with no nodes", () => {
    const outline = buildOutline(doc([], []), null)
    expect(outline.topics).toEqual([])
    expect(outline.count).toBe(0)
  })
})
