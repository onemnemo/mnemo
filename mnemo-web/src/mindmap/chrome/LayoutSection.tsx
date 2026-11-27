import { useT } from "@/i18n/useT"

import { LAYOUT_ALGORITHMS, type LayoutAlgorithm } from "../model/document"
import { LAYOUT_KEY } from "./choices"
import { LayoutGlyph } from "./glyphs"
import { StyleTile } from "./StyleTile"
import { TidyButton, type TidyButtonProps } from "./TidyButton"

export interface LayoutSectionProps extends TidyButtonProps {
  algorithm: LayoutAlgorithm | null
  onAlgorithm: (algorithm: LayoutAlgorithm) => void
}

/** The Layout section of the map style menu: its name with Tidy up beside it, then the arrangements. */
export function LayoutSection(props: LayoutSectionProps) {
  const t = useT()

  return (
    <div>
      <div className="flex items-center py-1 pl-2 pr-0.5">
        <h3 className="text-[11.5px] font-medium tracking-[0.01em] text-ink-3">
          {t("Mindmap", "Layout")}
        </h3>
        <span className="flex-1" />
        <TidyButton {...props} />
      </div>
      <div className="grid grid-cols-3 gap-1">
        {LAYOUT_ALGORITHMS.map((value) => (
          <StyleTile
            key={value}
            label={t("Mindmap", LAYOUT_KEY[value])}
            active={props.algorithm === value}
            onClick={() => props.onAlgorithm(value)}
          >
            <LayoutGlyph algorithm={value} />
          </StyleTile>
        ))}
      </div>
    </div>
  )
}
