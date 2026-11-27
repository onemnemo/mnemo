import { useLayoutEffect, useRef, useState } from "react"

import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { StyleTemplate } from "../model/document"
import { keepCanvasFocus } from "./keep-canvas-focus"
import { templateName } from "./template-names"
import { TemplatePreview } from "./template-look"

export interface StarterCardProps {
  templates: readonly StyleTemplate[]
  currentId: string | null
  onPick: (id: string) => void
  onClose: () => void
  /** Pixels from the top left of the map's pane, at the middle of the card's top edge. */
  at: { x: number; y: number }
  /** The pane's size, which the card keeps inside. */
  pane: { width: number; height: number }
}

const WIDTH = 470
const MARGIN = 8

/** The styles a new map can start from, each drawn as a small map, under its first node. */
export function StarterCard({ templates, currentId, onPick, onClose, at, pane }: StarterCardProps) {
  const t = useT()
  const card = useRef<HTMLElement>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => setHeight(card.current?.offsetHeight ?? 0))
  if (templates.length === 0) return null

  const half = WIDTH / 2 + MARGIN
  const left = Math.min(Math.max(at.x, half), Math.max(half, pane.width - half))
  const top = Math.max(MARGIN, Math.min(at.y, pane.height - height - MARGIN))

  return (
    <section
      ref={card}
      aria-label={t("Mindmap", "StarterTitle")}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        onClose()
      }}
      style={{ left, top, width: WIDTH }}
      className="pointer-events-auto absolute z-40 -translate-x-1/2 animate-pop-in rounded-[14px] bg-surface-float p-3.5 pb-3 shadow-float"
    >
      <div className="mb-2.5 flex items-baseline gap-2 px-1">
        <h2 className="text-[13.5px] font-semibold text-ink">{t("Mindmap", "StarterTitle")}</h2>
        <p className="text-[12.5px] text-ink-3">{t("Mindmap", "StarterLine")}</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {templates.slice(0, 6).map((template) => {
          const current = template.id === currentId
          return (
            <button
              key={template.id}
              type="button"
              aria-pressed={current}
              {...keepCanvasFocus}
              onClick={() => onPick(template.id)}
              className={cn(
                "grid justify-items-center gap-[5px] rounded-[9px] px-[3px] pb-[7px] pt-1.5 transition-colors",
                current ? "bg-frame-active shadow-[inset_0_0_0_1.5px_var(--ink-3)]" : "bg-canvas-sunken hover:bg-frame-hover",
              )}
            >
              <TemplatePreview template={template} />
              <span className={cn("max-w-full truncate text-[12px]", current ? "font-medium text-ink" : "text-ink-2")}>
                {templateName(t, template)}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
