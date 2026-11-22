import { elementKind, type MindmapDocument, type MindmapElement } from "../model/document"
import { flattenRuns } from "../model/runs"
import type { Scene } from "../model/scene"
import { accentOf } from "../scene/branch"
import { displayText, refGlyphOf, refKey, runsOf, type RefInfo } from "../scene/content"
import { analyzeHierarchy } from "../scene/hierarchy"

export interface OutlineTopic {
  readonly id: string
  readonly title: string
  readonly note: string
  readonly color: string | undefined
  readonly icon: string | undefined
  readonly depth: number
}

export interface Outline {
  readonly title: string
  readonly icon: string | undefined
  readonly count: number
  /** Pre-order, so a list indented by depth reads as the tree. */
  readonly topics: readonly OutlineTopic[]
}

function labelOf(element: MindmapElement | undefined, refs: ReadonlyMap<string, RefInfo>): string {
  if (!element) return ""
  const key = refKey(element.content)
  const ref = key ? refs.get(key) : undefined
  if (ref) return ref.label
  const runs = runsOf(element.content)
  return runs ? flattenRuns(runs) : displayText(element.content)
}

function splitLabel(label: string): { title: string; note: string } {
  const [first = "", ...rest] = label.split("\n")
  return { title: first.trim(), note: rest.join(" ").trim() }
}

export function buildOutline(
  document: MindmapDocument,
  scene: Scene | null,
  refs: ReadonlyMap<string, RefInfo> = new Map(),
): Outline {
  const hierarchy = analyzeHierarchy(document)
  const drawn = new Map(scene?.elements.map((element) => [element.id, element]))
  const elements = new Map((document.elements ?? []).map((element) => [element.id, element]))

  const topics: OutlineTopic[] = []
  const stack: { id: string; depth: number; inherited: string | undefined }[] = []
  let heading: { title: string; icon: string | undefined } | null = null

  // The first root is the map's heading. Any other root is a topic of its own.
  const rootIds = hierarchy.rootIds.filter((id) => elementKind(elements.get(id)!) === "node")
  for (let index = rootIds.length - 1; index >= 0; index--) {
    stack.push({ id: rootIds[index], depth: index === 0 ? -1 : 0, inherited: undefined })
  }

  while (stack.length > 0) {
    const { id, depth, inherited } = stack.pop()!
    const shown = drawn.get(id)
    const color = (shown ? accentOf(shown) : undefined) ?? inherited
    const element = elements.get(id)
    const { title, note } = splitLabel(labelOf(element, refs))
    const icon = shown?.icon ?? (element ? (refGlyphOf(element.content) ?? undefined) : undefined)

    if (depth === -1) {
      heading = { title, icon }
    } else {
      topics.push({ id, title, note, color, icon, depth })
    }

    const kids = hierarchy.childrenOf.get(id) ?? []
    for (let index = kids.length - 1; index >= 0; index--) {
      stack.push({ id: kids[index], depth: depth + 1, inherited: color })
    }
  }

  return {
    title: document.title?.trim() || heading?.title || "",
    icon: heading?.icon,
    count: hierarchy.byId.size,
    topics,
  }
}
