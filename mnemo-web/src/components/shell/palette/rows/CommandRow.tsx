import { AppIcon } from "@/components/icon/AppIcon"
import { Keycap } from "@/components/ui/keycap"
import type { CommandEntry } from "@/search/commands"

import type { OpenHow } from "../open-how"
import { MarkedAt } from "./MarkedAt"
import { ROW_TITLE, RowShell } from "./RowShell"

interface CommandRowProps {
  entry: CommandEntry
  id: string
  index: number
  active: boolean
  count?: number
  onHover: (index: number) => void
  onPick: (index: number, how: OpenHow) => void
}

export function CommandRow({ entry, id, index, active, count, onHover, onPick }: CommandRowProps) {
  return (
    <RowShell
      id={id}
      index={index}
      active={active}
      onHover={onHover}
      onPick={onPick}
      disabled={Boolean(entry.disabled)}
      leading={<AppIcon name={entry.command.icon} size={17} />}
      trailing={entry.disabled ?? (count ? count : entry.chord ? <Keycap chord={entry.chord} /> : null)}
    >
      <span className={ROW_TITLE}>
        <MarkedAt text={entry.label} idx={entry.match?.idx ?? []} />
      </span>
    </RowShell>
  )
}
