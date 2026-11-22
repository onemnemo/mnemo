import { useT } from "@/i18n/useT"
import { Z_LAYERS } from "@/lib/z-layers"

import { PageGlyph, type PeekKind } from "./PageGlyph"

const TAB_DROP = 96

interface FoldSubject {
  readonly title: string
  readonly emoji?: string
  readonly kind: PeekKind
}

/** The folded peek as a small tab on the window edge, below the page bar. */
export function FoldTab({
  subject,
  barInset,
  onShow,
}: {
  subject: FoldSubject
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
      className="peek-lift absolute right-0 flex w-[34px] flex-col items-center gap-2 rounded-l-[10px] bg-surface-float pt-2.5 pb-3 transition-colors hover:bg-frame-hover"
    >
      <PageGlyph emoji={subject.emoji} kind={subject.kind} size={15} />
      <span className="max-h-48 overflow-hidden text-[13px] leading-none font-[550] text-ink-2 [writing-mode:vertical-rl]">
        {subject.title}
      </span>
    </button>
  )
}
