import { useLayoutEffect, useRef } from "react"

import "@/notes/editor/marks/inline-marks.css"

import { openExternally } from "@/lib/external"
import { cn } from "@/lib/utils"
import type { InlineSpan } from "@/notes/model/types"

import { runsKey } from "../model/runs"
import type { SceneElement } from "../model/scene"
import { FONTS, fontScaleOf } from "../scene/measure"
import { RICH_BOX_CLASS, richBoxStyle } from "../scene/rich-box"
import { renderRuns } from "./render-runs"

// React does not render this subtree. It sizes to its content so a flex row cannot wrap a word.
export function RichLabel({
  element,
  runs,
  inset,
}: {
  element: SceneElement
  runs: readonly InlineSpan[]
  inset: number
}) {
  const host = useRef<HTMLSpanElement>(null)
  const latest = useRef(runs)
  latest.current = runs
  const key = runsKey(runs)

  useLayoutEffect(() => {
    if (host.current) {
      renderRuns(host.current, latest.current)
    }
  }, [key])

  const { text } = element
  const done = element.content.$type === "task" && (element.content as { done?: boolean }).done === true
  const faded = done || element.refMissing === true
  const font = {
    size: text.fontSize,
    weight: text.fontWeight,
    letterSpacing: text.letterSpacing,
    maxWidth: FONTS[fontScaleOf(text.fontSize)].maxWidth,
  }

  return (
    <span
      ref={host}
      // Links never navigate here since the window has no way back.
      onClickCapture={(event) => {
        const anchor = (event.target as Element | null)?.closest?.("a[href]")
        if (!anchor || !host.current?.contains(anchor)) {
          return
        }
        event.preventDefault()
        const href = anchor.getAttribute("href") ?? ""
        if ((event.ctrlKey || event.metaKey) && /^https?:/i.test(href)) {
          event.stopPropagation()
          openExternally(href)
        }
      }}
      className={cn(
        RICH_BOX_CLASS,
        "block shrink-0",
        (element.isRoot || element.kind === "shape") && "text-center",
        faded && "text-ink-3",
        done && "line-through",
        element.refMissing && "italic",
      )}
      style={{
        ...richBoxStyle({ font, lineHeight: text.lineHeight }),
        color: faded ? undefined : element.textColor,
        paddingLeft: element.padding.x + inset,
        paddingRight: element.padding.x + inset,
      }}
    />
  )
}
