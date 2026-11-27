import { AppIcon } from "@/components/icon/AppIcon"
import { TagPill } from "@/components/ui/tag-pill"
import { hueOfTag, useTagColours } from "@/notes/tags/tag-colours"

import type { OpenHow } from "../open-how"
import { RowShell } from "./RowShell"

interface TagRowProps {
  tag: string
  count: number
  id: string
  index: number
  active: boolean
  onHover: (index: number) => void
  onPick: (index: number, how: OpenHow) => void
}

export function TagRow({ tag, count, id, index, active, onHover, onPick }: TagRowProps) {
  const hue = hueOfTag(tag, useTagColours())
  return (
    <RowShell id={id} index={index} active={active} onHover={onHover} onPick={onPick} leading={<AppIcon name="hash" size={17} />} trailing={count}>
      <span className="flex">
        <TagPill hue={hue}>{tag}</TagPill>
      </span>
    </RowShell>
  )
}
