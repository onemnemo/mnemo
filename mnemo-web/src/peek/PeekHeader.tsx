import { AppIcon } from "@/components/icon/AppIcon"
import { FrameButton } from "@/components/shell/topbar/FrameButton"
import type { RowSteps } from "@/databases/row/row-order"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { PageGlyph, type PeekKind } from "./PageGlyph"
import { usePeekStore } from "./store"

const BUTTON_CLASS = "size-7 rounded-md text-ink-3"

/** It stays focusable at the first and last row, so a held key does not lose the focus. */
function StepButton({ icon, label, chord, to }: { icon: string; label: string; chord: string; to: string | null }) {
  return (
    <FrameButton
      icon={icon}
      label={label}
      chord={chord}
      aria-disabled={to === null || undefined}
      onClick={() => {
        if (to !== null) usePeekStore.getState().stepPeek(to)
      }}
      className={cn(BUTTON_CLASS, to === null && "cursor-default opacity-45 hover:bg-transparent hover:text-ink-3")}
    />
  )
}

export function PeekHeader({
  title,
  loading = false,
  emoji,
  kind,
  database,
  onOpenFull,
  steps = null,
  docked,
  forcedFloat = false,
}: {
  title: string
  loading?: boolean
  emoji?: string
  kind: PeekKind
  database?: boolean
  onOpenFull?: () => void
  steps?: RowSteps | null
  docked: boolean
  forcedFloat?: boolean
}) {
  const t = useT()
  const last = usePeekStore((s) => s.back[s.back.length - 1])
  // A page left while loading has no stored title.
  const from = last ? last.title.trim() || t("Notes", "Untitled") : null

  return (
    <header className="peek-header flex h-11 shrink-0 items-center gap-0.5 pr-2.5 pl-3">
      {last ? (
        <FrameButton
          icon="arrow-left"
          label={t("Common", "Back")}
          onClick={() => usePeekStore.getState().goBack()}
          className={BUTTON_CLASS}
        />
      ) : null}
      <FrameButton
        icon="chevrons-right"
        label={t("App", "PeekFold")}
        onClick={() => usePeekStore.getState().toggleCollapsed()}
        className={BUTTON_CLASS}
      />
      {onOpenFull ? (
        <FrameButton icon="maximize-2" label={t("App", "PeekOpenFull")} onClick={onOpenFull} className={BUTTON_CLASS} />
      ) : null}
      {steps ? (
        <>
          <StepButton icon="chevron-up" label={t("App", "PeekPrevious")} chord="Alt+K" to={steps.previous} />
          <StepButton icon="chevron-down" label={t("App", "PeekNext")} chord="Alt+J" to={steps.next} />
        </>
      ) : null}
      <div className="ml-1 flex min-w-0 flex-1 items-center gap-0.5">
        {last ? (
          <>
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => usePeekStore.getState().goBack()}
              className="min-w-[2.5rem] shrink truncate rounded-md px-1.5 py-1 text-[14px] tracking-[-0.008em] text-ink-2 transition-colors hover:bg-frame-hover hover:text-ink"
            >
              {from}
            </button>
            <AppIcon name="chevron-right" size={14} strokeWidth={2} className="shrink-0 text-ink-3/70" />
          </>
        ) : null}
        <span
          title={title}
          aria-current="page"
          className="flex min-w-0 shrink-[0.1] items-center gap-1.5 overflow-hidden px-1.5 py-1 text-[14px] font-medium tracking-[-0.008em] text-ink"
        >
          <span className="flex shrink-0 items-center">
            <PageGlyph emoji={emoji} kind={kind} database={database} size={16} iconClassName="text-ink-icon" />
          </span>
          {loading ? null : <span className="truncate">{title}</span>}
        </span>
      </div>
      {forcedFloat ? null : (
        <FrameButton
          icon={docked ? "picture-in-picture-2" : "panel-right"}
          label={docked ? t("App", "PeekFloat") : t("App", "PeekDock")}
          onClick={() => usePeekStore.getState().setPlacement(docked ? "overlay" : "docked")}
          className={BUTTON_CLASS}
        />
      )}
      <FrameButton
        icon="x"
        label={t("Common", "Close")}
        onClick={() => usePeekStore.getState().closePeek()}
        className={BUTTON_CLASS}
      />
    </header>
  )
}
