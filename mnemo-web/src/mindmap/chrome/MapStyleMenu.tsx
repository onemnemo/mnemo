import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Tooltip } from "@/components/ui/tooltip"
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverGroupLabel,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { ArrangeCount } from "../api"
import {
  LAYOUT_ALGORITHMS,
  type CanvasBackground,
  type LayoutAlgorithm,
  type StyleTemplate,
} from "../model/document"
import { returnFocusToMap } from "../page/route-guards"
import { barButton, keepCanvasFocus } from "./bar-button"
import { LAYOUT_KEY } from "./choices"
import { BackgroundGlyph, BranchGlyph, LayoutGlyph } from "./glyphs"
import { TemplateDots } from "./template-look"
import { BRANCH_MATERIALS, type BranchMaterial } from "./material"
import { useArrangeCount } from "./useArrangeCount"

const BACKGROUNDS: readonly { value: CanvasBackground; key: string }[] = [
  { value: "dots", key: "BackgroundDots" },
  { value: "grid", key: "BackgroundGrid" },
  { value: "plain", key: "BackgroundPlain" },
]

export interface MapStyleMenuProps {
  /** The arrangement every cluster agrees on, or null when they disagree or none was chosen. */
  algorithm: LayoutAlgorithm | null
  onAlgorithm: (algorithm: LayoutAlgorithm) => void
  /** Lay the map out again under the arrangement it already has. */
  onArrange: () => void
  /** False for a map with nothing in it to arrange. */
  canArrange: boolean
  /** The revision the map is at, so a count asked for an older one is not shown. */
  revision: number
  /** Changes whenever the sizes an arrange would send may have, so the count is asked again. */
  sizesKey: unknown
  /** How many nodes Arrange now would move, asked each time the menu opens. */
  countArrange: (signal: AbortSignal) => Promise<ArrangeCount | null>
  material: BranchMaterial
  onMaterial: (material: BranchMaterial) => void
  templates: readonly StyleTemplate[]
  templateId: string | null
  onTemplate: (id: string) => void
  /** Which templates ship in the build. Everything else is the user's, and can be thrown away. */
  builtInIds: readonly string[]
  onDeleteTemplate: (template: StyleTemplate) => void
  background: CanvasBackground
  onBackground: (background: CanvasBackground) => void
}

/**
 * One control for everything about how the map looks.
 *
 * One rather than several, because the alternative is what the desktop has: an arrangement row in
 * the header and a Layout section in an inspector, free to disagree about which arrangement is on.
 * Everything here is a document-wide or per-cluster property, which is exactly what does not belong
 * on a bar that only appears when something is selected.
 *
 * Every choice is an ordinary edit. Picking an arrangement lays the map out and remembers the
 * choice in the same step, so one undo puts back both. Laying out again is here too, under the
 * arrangement it uses, since a header button for it reads as a second control for the same thing.
 */
export function MapStyleMenu({
  algorithm,
  onAlgorithm,
  onArrange,
  canArrange,
  revision,
  sizesKey,
  countArrange,
  material,
  onMaterial,
  templates,
  templateId,
  onTemplate,
  builtInIds,
  onDeleteTemplate,
  background,
  onBackground,
}: MapStyleMenuProps) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const moves = useArrangeCount(open && canArrange, revision, sizesKey, countArrange)
  const arranged = canArrange && moves === 0

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" {...keepCanvasFocus} className={barButton()}>
          <AppIcon name="common/sitemap" size={15} className="text-ink-icon" />
          {t("Mindmap", "MapStyle")}
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-[288px] p-1.5" onCloseAutoFocus={returnFocusToMap}>
        <PopoverGroupLabel>{t("Mindmap", "GroupArrangement")}</PopoverGroupLabel>
        <div className="grid grid-cols-3 gap-1 px-1">
          {LAYOUT_ALGORITHMS.map((value) => (
            <Tile
              key={value}
              label={t("Mindmap", LAYOUT_KEY[value])}
              active={algorithm === value}
              onClick={() => onAlgorithm(value)}
            >
              <LayoutGlyph algorithm={value} />
            </Tile>
          ))}
        </div>

        {/* Here rather than in the header, where it read as a second name for the arrangement. The
            tooltip marks the wrapper because a disabled button takes no pointer events, and why it
            is disabled is the tooltip that matters. */}
        <Tooltip label={t("Mindmap", arranged ? "AlreadyArranged" : "LayoutTooltip")}>
          <div className="px-1 pt-1">
            <PopoverClose asChild>
              <Button
                variant="outline"
                size="md"
                // Called with no arguments on purpose: the handler is passed the click, and an arrange
                // reads its first argument as the arrangement to use.
                onClick={() => onArrange()}
                disabled={arranged || !canArrange}
                icon={<AppIcon name="common/sitemap" size={14} />}
                className="w-full"
              >
                {t("Mindmap", "ArrangeNow")}
              </Button>
            </PopoverClose>
          </div>
        </Tooltip>

        {/* Its own control rather than a side effect of the palette. Burying "how are the lines
            drawn" inside a colour preset is what made the prototype's edge system feel missing. */}
        <div className="mx-1 mt-2 h-px bg-line-soft" />
        <PopoverGroupLabel>{t("Mindmap", "GroupBranches")}</PopoverGroupLabel>
        <div className="grid grid-cols-3 gap-1 px-1">
          {BRANCH_MATERIALS.map((entry) => (
            <Tile
              key={entry.value}
              label={t("Mindmap", entry.key)}
              active={material === entry.value}
              onClick={() => onMaterial(entry.value)}
              drawn
            >
              <BranchGlyph material={entry.value} />
            </Tile>
          ))}
        </div>

        <PopoverGroupLabel>{t("Mindmap", "Style")}</PopoverGroupLabel>
        <div className="px-1">
          {templates.map((template) => {
            // A built-in lives in the build, not the store, so there is nothing about it to throw
            // away. Which is which is told by the server rather than read off the id, so an
            // imported template is not mistaken for a shipped one by the shape of its name.
            const mine = !builtInIds.includes(template.id)
            return (
              <div key={template.id} className="group relative flex items-center">
                <button
                  type="button"
                  aria-pressed={template.id === templateId}
                  onClick={() => onTemplate(template.id)}
                  className={cn(
                    "flex h-[34px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors",
                    mine && "pr-8",
                    template.id === templateId
                      ? "bg-frame-active font-medium text-ink"
                      : "text-ink-2 hover:bg-frame-hover hover:text-ink",
                  )}
                >
                  <TemplateDots template={template} />
                  <span className="truncate">{template.name}</span>
                  {template.id === templateId ? (
                    <AppIcon
                      name="common/check"
                      size={15}
                      className={cn("ml-auto shrink-0 text-ink-2", mine && "group-hover:opacity-0")}
                    />
                  ) : null}
                </button>
                {mine ? (
                  <button
                    type="button"
                    title={t("Mindmap", "DeleteTemplate")}
                    aria-label={t("Mindmap", "DeleteTemplate")}
                    onClick={() => onDeleteTemplate(template)}
                    className="absolute right-1 grid size-6 place-items-center rounded-md text-ink-3 opacity-0 transition-opacity hover:bg-frame-hover hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <AppIcon name="common/trash" size={13} />
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>

        <PopoverGroupLabel>{t("Mindmap", "GroupBackground")}</PopoverGroupLabel>
        <div className="grid grid-cols-3 gap-1 px-1 pb-1">
          {BACKGROUNDS.map((entry) => (
            <Tile
              key={entry.value}
              label={t("Mindmap", entry.key)}
              active={background === entry.value}
              onClick={() => onBackground(entry.value)}
              drawn
            >
              <BackgroundGlyph background={entry.value} />
            </Tile>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** A preview over its own name. Every choice in this panel is a picture of what it does. */
function Tile({
  label,
  active,
  onClick,
  drawn,
  children,
}: {
  label: string
  active: boolean
  onClick: () => void
  /** The roomier tile that carries a drawn glyph. The layout tiles keep their own. */
  drawn?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex flex-col items-center rounded-lg transition-colors",
        drawn ? "gap-[5px] pb-[7px] pt-2" : "gap-1 py-1.5",
        active ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
      )}
    >
      {children}
      <span className={cn("max-w-full truncate px-1", drawn ? "text-[11.5px]" : "text-[10.5px]", drawn && active && "font-medium")}>
        {label}
      </span>
    </button>
  )
}
