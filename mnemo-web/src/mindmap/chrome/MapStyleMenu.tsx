import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import {
  Popover,
  PopoverContent,
  PopoverGroupLabel,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { ArrangeCount } from "../api"
import {
  type CanvasBackground,
  type LayoutAlgorithm,
  type StyleTemplate,
} from "../model/document"
import { returnFocusToMap } from "../page/route-guards"
import { barButton } from "@/components/shell/pagebar/bar-button"
import { keepCanvasFocus } from "./keep-canvas-focus"
import { BackgroundGlyph, BranchGlyph } from "./glyphs"
import { LayoutSection } from "./LayoutSection"
import { StyleTile } from "./StyleTile"
import { templateName } from "./template-names"
import { TemplateDots } from "./template-look"
import { BRANCH_MATERIALS, type BranchMaterial } from "./material"
import { useArrangeCount } from "./useArrangeCount"

const BACKGROUNDS: readonly { value: CanvasBackground; key: string }[] = [
  { value: "dots", key: "BackgroundDots" },
  { value: "grid", key: "BackgroundGrid" },
  { value: "plain", key: "BackgroundPlain" },
]

export interface MapStyleMenuProps {
  algorithm: LayoutAlgorithm | null
  onAlgorithm: (algorithm: LayoutAlgorithm) => void
  onArrange: () => void
  canArrange: boolean
  revision: number
  sizesKey: unknown
  countArrange: (signal: AbortSignal) => Promise<ArrangeCount | null>
  material: BranchMaterial
  onMaterial: (material: BranchMaterial) => void
  templates: readonly StyleTemplate[]
  templateId: string | null
  onTemplate: (id: string) => void
  builtInIds: readonly string[]
  onDeleteTemplate: (template: StyleTemplate) => void
  background: CanvasBackground
  onBackground: (background: CanvasBackground) => void
}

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

      <PopoverContent
        align="end"
        className="w-[288px] p-1.5"
        // Focus the panel so Tidy up shows no ring on a click.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true })
        }}
        onCloseAutoFocus={returnFocusToMap}
      >
        <LayoutSection
          algorithm={algorithm}
          onAlgorithm={onAlgorithm}
          onArrange={onArrange}
          canArrange={canArrange}
          moves={moves}
          arranged={arranged}
        />

        <div className="mx-1 mt-2 h-px bg-line-soft" />
        <PopoverGroupLabel>{t("Mindmap", "GroupBranches")}</PopoverGroupLabel>
        <div className="grid grid-cols-3 gap-1 px-1">
          {BRANCH_MATERIALS.map((entry) => (
            <StyleTile
              key={entry.value}
              label={t("Mindmap", entry.key)}
              active={material === entry.value}
              onClick={() => onMaterial(entry.value)}
            >
              <BranchGlyph material={entry.value} />
            </StyleTile>
          ))}
        </div>

        <PopoverGroupLabel>{t("Mindmap", "Style")}</PopoverGroupLabel>
        <div className="px-1">
          {templates.map((template) => {
            // Built-in templates ship in the build so only the others can be deleted.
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
                  <span className="truncate">{templateName(t, template)}</span>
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
            <StyleTile
              key={entry.value}
              label={t("Mindmap", entry.key)}
              active={background === entry.value}
              onClick={() => onBackground(entry.value)}
            >
              <BackgroundGlyph background={entry.value} />
            </StyleTile>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
