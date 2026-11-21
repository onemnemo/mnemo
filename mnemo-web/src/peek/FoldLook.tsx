import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { Z_LAYERS } from "@/lib/z-layers"

const TAB_DROP = 96

interface FoldSubject {
  readonly title: string
  readonly emoji?: string
  readonly kind: "note" | "card"
}

function PageGlyph({ emoji, kind, size }: { emoji?: string; kind: FoldSubject["kind"]; size: number }) {
  if (emoji) return <span style={{ fontSize: size }} className="leading-none">{emoji}</span>
  return <AppIcon name={kind === "card" ? "layers" : "common/file-text"} size={size} className="text-ink-3" />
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
  const label = subject.title ? `${t("App", "PeekExpand")} · ${subject.title}` : t("App", "PeekExpand")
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

/** The folded peek as a full height column. Clicking anywhere on it shows the peek again. */
export function FoldStrip({
  subject,
  onShow,
  onClose,
}: {
  subject: FoldSubject
  onShow: () => void
  onClose: () => void
}) {
  const t = useT()
  return (
    <div
      onClick={onShow}
      className="absolute inset-0 flex cursor-pointer flex-col items-center gap-1.5 bg-frame pt-2 pb-2.5"
    >
      <button
        type="button"
        data-peek-fold
        aria-label={t("App", "PeekExpand")}
        title={t("App", "PeekExpand")}
        className="grid size-7 place-items-center rounded-[7px] text-ink-3 hover:bg-frame-hover hover:text-ink"
      >
        <AppIcon name="chevrons-left" size={17} />
      </button>
      <span className="mt-1.5">
        <PageGlyph emoji={subject.emoji} kind={subject.kind} size={17} />
      </span>
      <span className="mt-1 min-h-0 flex-1 overflow-hidden text-[13.5px] leading-none font-[550] text-ellipsis whitespace-nowrap text-ink-2 [writing-mode:vertical-rl]">
        {subject.title}
      </span>
      <button
        type="button"
        aria-label={t("Common", "Close")}
        title={t("Common", "Close")}
        onClick={(event) => {
          event.stopPropagation()
          onClose()
        }}
        className="grid size-7 place-items-center rounded-[7px] text-ink-3 hover:bg-frame-hover hover:text-ink"
      >
        <AppIcon name="x" size={16} />
      </button>
    </div>
  )
}
