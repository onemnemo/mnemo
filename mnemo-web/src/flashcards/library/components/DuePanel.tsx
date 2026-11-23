import type { DueCountsDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { formatCount } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { MixBar } from "../../bits"
import { aroundCount } from "../../count-label"
import type { AheadChoice, AheadTargets } from "../ahead-target"
import { estimatedMinutes } from "../tree"

/** Today's work and the button that starts it, or ahead buttons once caught up. */
export function DuePanel({
  due,
  aheadTargets,
  onStudy,
  onAhead,
}: {
  due: DueCountsDto
  /** The deck a caught-up library studies ahead in, per window. */
  aheadTargets: AheadTargets
  onStudy: () => void
  onAhead: (days: 3 | 7) => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  if (due.total === 0) {
    return (
      <div className="flex items-center gap-4 rounded-xl bg-canvas-sunken px-5 py-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-canvas shadow-[0_0_0_1px_var(--line-soft)]">
          <AppIcon name="sparkles" size={18} strokeWidth={1.6} className="text-ink-2" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium text-ink">{fc("CaughtUpTitle")}</p>
          <p className="mt-0.5 text-[12.5px] text-ink-2">{fc("CaughtUpMessage")}</p>
        </div>
        <div className="flex shrink-0 items-start gap-2">
          <AheadButton label={fc("StudyAhead3Days")} target={aheadTargets.three} onClick={() => onAhead(3)} />
          <AheadButton label={fc("StudyAhead7Days")} target={aheadTargets.seven} onClick={() => onAhead(7)} />
        </div>
      </div>
    )
  }

  const legend = [
    { fill: "bg-state-due", format: "SummaryReviewFormat", value: due.due },
    { fill: "bg-state-learn", format: "SummaryLearnFormat", value: due.learning },
    { fill: "bg-state-new", format: "SummaryNewFormat", value: due.new },
  ] as const

  return (
    <div className="grid gap-3.5 rounded-xl bg-canvas-sunken px-5.5 py-5">
      <div className="flex items-center gap-3.5">
        <span className="text-[30px] leading-none font-[650] tracking-[-0.02em] tabular-nums text-ink">
          {formatCount(due.total)}
        </span>
        <span className="text-[14px] text-ink-2">{fc("DuePanelCardsDueToday")}</span>
        <span className="flex-1" />
        <Button onClick={onStudy} icon={<AppIcon name="common/play-filled" size={13} />} className="h-9 shrink-0 px-3.5">
          {fc("StudyAll")}
        </Button>
      </div>

      <MixBar counts={due} />

      <div className="flex flex-wrap items-center gap-x-5.5 gap-y-1 text-[13px] text-ink-3">
        {legend.map((item) => {
          const [before, after] = aroundCount((marker) => fc(item.format, { 0: marker }))
          return (
            <span key={item.format} className="flex items-center gap-1.5">
              <span className={`size-[7px] rounded-full ${item.fill}`} />
              <span>
                {before}
                <b className="font-semibold tabular-nums text-ink">{formatCount(item.value)}</b>
                {after}
              </span>
            </span>
          )
        })}
        <span className="flex-1" />
        <span>{fc("EstimatedMinutesFormat", { 0: estimatedMinutes(due.total) })}</span>
      </div>
    </div>
  )
}

function AheadButton({ label, target, onClick }: { label: string; target: AheadChoice | null; onClick: () => void }) {
  return (
    <div className="grid w-[150px] justify-items-center gap-1">
      <Button variant="outline" disabled={!target} onClick={onClick}>
        {label}
        {target ? <span className="ml-2 tabular-nums text-ink-3">{formatCount(target.count)}</span> : null}
      </Button>
      {target ? <span className="text-center text-[12px] leading-snug text-ink-3">{target.deckName}</span> : null}
    </div>
  )
}
