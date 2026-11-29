// Uses the projector's measureNode so the box matches the committed size.

import type { InlineSpan } from "@/notes/model/types"

import { displayText, isRef, runsOf, type ContentBody } from "../scene/content"
import { fontScaleOf, measureNode, type MeasuredNode } from "../scene/measure"
import { sceneMeasurers } from "../scene/measurers"
import type { SceneElement } from "../model/scene"

// runs is set only when the field is a formatted editor.
export interface LiveLabel {
  readonly text: string
  readonly runs?: readonly InlineSpan[] | null
}

export function liveBodyOf(element: SceneElement, live: LiveLabel): ContentBody {
  if (element.content.$type === "code") {
    return "code"
  }
  return live.runs ? "rich" : "label"
}

export function measureFor(element: SceneElement, live: LiveLabel): MeasuredNode {
  return measureNode(
    {
      text: live.text,
      shape: element.nodeShape,
      fontScale: fontScaleOf(element.text.fontSize),
      isRoot: element.isRoot,
      isTask: element.content.$type === "task",
      isCollapsed: element.collapsed === true,
      isRef: isRef(element.content),
      badge: element.refBadge,
      body: liveBodyOf(element, live),
      runs: live.runs ?? undefined,
    },
    sceneMeasurers(),
  )
}

// A link with no title is measured as the address it is drawn with.
export function isAutoSized(element: SceneElement): boolean {
  const measured = measureFor(element, { text: displayText(element.content), runs: runsOf(element.content) })
  return measured.width === element.width && measured.height === element.height
}
