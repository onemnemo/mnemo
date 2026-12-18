import { ContextMenuItem } from "@/components/ui/context-menu"
import { TagPill } from "@/components/ui/tag-pill"
import { useT } from "@/i18n/useT"
import { hueOfTag, useTagColours } from "@/notes/tags/tag-colours"
import { canOpenInTab, canPeek, type Hit } from "@/search/types"

import type { OpenHow } from "../open-how"
import { hitTitle } from "./hit-title"
import { HitIcon } from "./HitIcon"
import { Marked } from "./Marked"
import { ROW_TITLE, RowShell } from "./RowShell"

function HitMenu({ hit, index, onPick }: { hit: Hit; index: number; onPick: (index: number, how: OpenHow) => void }) {
  const t = useT()
  return (
    <>
      <ContextMenuItem icon="external-link" onSelect={() => onPick(index, "open")}>
        {t("GlobalSearch", "HintOpen")}
      </ContextMenuItem>
      <ContextMenuItem icon="plus" onSelect={() => onPick(index, "tab")}>
        {t("Sidebar", "OpenInNewTab")}
      </ContextMenuItem>
      {canPeek(hit) ? (
        <ContextMenuItem icon="common/panel-right" onSelect={() => onPick(index, "peek")}>
          {t("App", "PeekOpenInSidePeek")}
        </ContextMenuItem>
      ) : null}
    </>
  )
}

interface HitRowProps {
  hit: Hit
  tokens: readonly string[]
  id: string
  index: number
  active: boolean
  showTags?: boolean
  /** A tag every row has, so it is left out of the row's tags. */
  hideTag?: string
  /** Shows where the item is under its title instead of at the end. */
  placeBelow?: boolean
  onMenuOpenChange?: (open: boolean) => void
  onMenuClosed?: () => void
  onHover: (index: number) => void
  onPick: (index: number, how: OpenHow) => void
}

export function HitRow({ hit, tokens, id, index, active, showTags, hideTag, placeBelow, onMenuOpenChange, onMenuClosed, onHover, onPick }: HitRowProps) {
  const t = useT()
  const colours = useTagColours()
  const place = hit.place ?? hit.context
  const snippet = placeBelow ? place : hit.kind === "card" ? undefined : hit.snippet
  const tags = (hit.tags ?? []).filter((tag) => !hideTag || tag.toLowerCase() !== hideTag.toLowerCase())
  return (
    <RowShell
      id={id}
      index={index}
      active={active}
      tall={Boolean(snippet)}
      onHover={onHover}
      onPick={onPick}
      leading={<HitIcon hit={hit} />}
      onMenuOpenChange={onMenuOpenChange}
      onMenuClosed={onMenuClosed}
      menu={canOpenInTab(hit) ? <HitMenu hit={hit} index={index} onPick={onPick} /> : undefined}
      trailing={
        showTags && tags.length ? (
          <span className="flex gap-1">
            {tags.slice(0, 3).map((tag) => (
              <TagPill key={tag} hue={hueOfTag(tag, colours)}>
                {tag}
              </TagPill>
            ))}
          </span>
        ) : placeBelow ? null : (
          place
        )
      }
    >
      <span className={ROW_TITLE}>
        <Marked text={hitTitle(hit, t)} tokens={tokens} />
      </span>
      {snippet ? (
        <span className="truncate text-[12.5px] text-ink-3">
          <Marked text={snippet} tokens={tokens} />
        </span>
      ) : null}
    </RowShell>
  )
}
