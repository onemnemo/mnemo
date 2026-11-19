import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import { Body, Head, Meter, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import type { StudyGoal } from "./goals"
import { useStudyGoals } from "./useStudyGoals"

const NS = "WidgetGoals"

/**
 * Today's targets for cards, sessions and minutes.
 *
 * The same three goals, composed to the room. One column and one row is the lead goal alone, as a
 * number and a bar. A short wide tile sets the three side by side. A tall tile stacks them with
 * their full names, which is the only shape with room to say what each number counts.
 */
export function StudyGoalsWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const locale = useI18nStore((state) => state.language)
  const title = useWidgetTitle(manifest)
  const goals = useStudyGoals(instance, manifest)

  if (goals.state !== "ready") {
    return (
      <Body>
        <Head title={title} icon="target" />
        {goals.state === "loading" ? <WidgetLoading rows={3} /> : <WidgetError onRetry={goals.retry} />}
      </Body>
    )
  }

  const count = (goal: StudyGoal) => <Stat value={goal.completed.toLocaleString(locale)} unit={t(NS, "OfTarget", { 0: goal.target.toLocaleString(locale) })} />

  if (instance.size.rows >= 2) {
    return (
      <Body>
        <Head title={title} icon="target" />
        <div className="flex flex-1 flex-col justify-around gap-5">
          {goals.goals.map((goal) => (
            <div key={goal.titleKey} className="min-w-0">
              <p className="mb-1.5 truncate text-[13px] text-ink-3">{t(NS, goal.titleKey)}</p>
              {count(goal)}
              <Meter percent={goal.percent} className="mt-2.5" />
            </div>
          ))}
        </div>
      </Body>
    )
  }

  if (renderColumns < 2) {
    const lead = goals.goals[0]
    return (
      <Body>
        <Head title={title} icon="target" />
        {count(lead)}
        <p className="mb-2 mt-auto truncate text-[12.5px] text-ink-3">{t(NS, `${lead.titleKey}Short`)}</p>
        <Meter percent={lead.percent} />
      </Body>
    )
  }

  return (
    <Body>
      <Head title={title} icon="target" />
      <div className="grid flex-1 grid-cols-3 gap-6">
        {goals.goals.map((goal) => (
          <div key={goal.titleKey} className="flex min-w-0 flex-col">
            {count(goal)}
            <p className="mt-1 truncate text-[12.5px] text-ink-3">{t(NS, `${goal.titleKey}Short`)}</p>
            <Meter percent={goal.percent} className="mt-auto" />
          </div>
        ))}
      </div>
    </Body>
  )
}
