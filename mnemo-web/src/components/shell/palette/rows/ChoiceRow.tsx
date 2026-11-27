import { AppIcon } from "@/components/icon/AppIcon"
import type { RankedChoice } from "@/search/commands"

import type { OpenHow } from "../open-how"
import { MarkedAt } from "./MarkedAt"
import { ROW_TITLE, RowShell } from "./RowShell"

interface ChoiceRowProps {
  ranked: RankedChoice
  id: string
  index: number
  active: boolean
  onHover: (index: number) => void
  onPick: (index: number, how: OpenHow) => void
}

export function ChoiceRow({ ranked, id, index, active, onHover, onPick }: ChoiceRowProps) {
  const { choice, idx } = ranked
  const leading = choice.swatch ? (
    <span aria-hidden className="block size-3.5 rounded-full shadow-[0_0_0_1px_var(--line)]" style={{ background: choice.swatch }} />
  ) : choice.icon ? (
    <AppIcon name={choice.icon} size={17} />
  ) : null
  return (
    <RowShell
      id={id}
      index={index}
      active={active}
      onHover={onHover}
      onPick={onPick}
      leading={leading}
      trailing={choice.current ? <AppIcon name="check" size={16} /> : choice.trailing}
    >
      <span className={ROW_TITLE}>
        <MarkedAt text={choice.label} idx={idx} />
      </span>
    </RowShell>
  )
}
