import { useT } from "@/i18n/useT"
import { Z_LAYERS } from "@/lib/z-layers"

import { PageGlyph, type PeekKind } from "./PageGlyph"

// Pixels the tab drops below the bar.
const TAB_DROP = 96

export function FoldTab({
  title,
  emoji,
  kind,
  database,
  barInset,
  onShow,
}: {
  title: string
  emoji?: string
  kind: PeekKind
  database?: boolean
  barInset: number
  onShow: () => void
}) {
  const t = useT()
  const label = t("App", "PeekExpand")
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onShow}
      data-peek-fold
      style={{ top: barInset + TAB_DROP, zIndex: Z_LAYERS.peek }}
      className="peek-lift absolute right-0 flex w-[34px] flex-col items-center gap-2 rounded-l-pop bg-surface-float pt-2.5 pb-3 transition-colors hover:bg-frame-hover"
    >
      <PageGlyph emoji={emoji} kind={kind} database={database} size={15} />
      <span className="max-h-48 overflow-hidden text-[13px] leading-none font-[550] text-ink-2 [writing-mode:vertical-rl]">
        {title}
      </span>
    </button>
  )
}
