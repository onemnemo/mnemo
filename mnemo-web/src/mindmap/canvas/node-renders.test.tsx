// @vitest-environment jsdom

import { act, memo } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { estimateWidth, measurersFrom } from "../scene/measure"
import { projectScene, type ProjectOptions } from "../scene/project"
import type { MindmapDocument, MindmapElement, StyleTemplate } from "../model/document"
import type { Scene, SceneElement } from "../model/scene"
import { MindmapNode } from "./MindmapNode"

let bodies = 0

vi.mock("@/i18n/useT", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/i18n/useT")>()
  return {
    ...real,
    useT: () => {
      bodies += 1
      return real.useT()
    },
  }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DAWN: StyleTemplate = {
  id: "dawn-classic",
  name: "Dawn Classic",
  rootStyle: { fill: "accent", textColor: "onAccent", nodeShape: "card", fontScale: "l" },
  depthRules: [{ minDepth: 1, style: { nodeShape: "card", fontScale: "m" } }],
}

function mapOf(count: number): MindmapDocument {
  const elements: MindmapElement[] = [{ id: "r", kind: "node", content: { $type: "text", text: "root" } }]
  const edges = []
  for (let i = 0; i < count; i++) {
    elements.push({ id: `n${i}`, kind: "node", content: { $type: "text", text: `node ${i}` } })
    edges.push({ id: `e${i}`, fromId: "r", toId: `n${i}`, kind: "hierarchy" as const })
  }
  return { id: "m", elements, edges }
}

function retitle(source: MindmapDocument, id: string, text: string): MindmapDocument {
  return {
    ...source,
    elements: source.elements!.map((element) =>
      element.id === id ? { ...element, content: { $type: "text", text } } : element,
    ),
  }
}

const counts = new Map<string, number>()

const Probe = memo(function Probe({ element }: { element: SceneElement }) {
  counts.set(element.id, (counts.get(element.id) ?? 0) + 1)
  return <MindmapNode element={element} />
})

function World({ scene }: { scene: Scene }) {
  return (
    <div>
      {scene.elements.map((element) => (
        <Probe key={element.id} element={element} />
      ))}
    </div>
  )
}

let container: HTMLElement
let root: Root

beforeEach(() => {
  counts.clear()
  bodies = 0
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("a committed edit", () => {
  const SIZE = 40

  it("re-runs one node's render body and lets every other node bail", () => {
    const opts: ProjectOptions = {
      templates: [DAWN],
      defaultTemplateId: DAWN.id,
      measurers: measurersFrom(estimateWidth),
    }
    const source = mapOf(SIZE)

    act(() => root.render(<World scene={projectScene(source, opts)} />))

    expect(counts.get("n7")).toBe(1)
    expect(bodies).toBe(SIZE + 1)

    counts.clear()
    bodies = 0

    act(() => root.render(<World scene={projectScene(retitle(source, "n7", "renamed"), opts)} />))

    expect(counts.get("n7")).toBe(1)
    expect(bodies).toBe(1)
    expect(container.querySelectorAll("[data-mm-id]")).toHaveLength(SIZE + 1)
    expect(container.textContent).toContain("renamed")
  })

  it("does not bail on anything when the whole document was replaced", () => {
    const opts: ProjectOptions = {
      templates: [DAWN],
      defaultTemplateId: DAWN.id,
      measurers: measurersFrom(estimateWidth),
    }
    const source = mapOf(SIZE)

    act(() => root.render(<World scene={projectScene(source, opts)} />))

    counts.clear()
    bodies = 0

    const reloaded = JSON.parse(JSON.stringify(source)) as MindmapDocument
    act(() => root.render(<World scene={projectScene(reloaded, opts)} />))

    expect(bodies).toBe(SIZE + 1)
  })
})
