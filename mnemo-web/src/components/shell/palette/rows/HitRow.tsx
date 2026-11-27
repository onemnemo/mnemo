import { ContextMenuItem } from "@/components/ui/context-menu"
import { TagPill } from "@/components/ui/tag-pill"
import { useT } from "@/i18n/useT"
import { hueOfTag, useTagColours } from "@/notes/tags/tag-colours"
import { canOpenInTab, canPeek, type Hit } from "@/search/types"

import type { OpenHow } from "../open-how"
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
  /** Shows the hit's tags as pills in place of its folder, for the tag scope. */
  showTags?: boolean
  onMenuOpenChange?: (open: boolean) => void
  onMenuClosed?: () => void
  onHover: (index: number) => void
  onPick: (index: number, how: OpenHow) => void
}

export function HitRow({ hit, tokens, id, index, active, showTags, onMenuOpenChange, onMenuClosed, onHover, onPick }: HitRowProps) {
  const colours = useTagColours()
  const snippet = hit.kind === "card" ? undefined : hit.snippet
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
        showTags && hit.tags?.length ? (
          <span className="flex gap-1">
            {hit.tags.slice(0, 3).map((tag) => (
              <TagPill key={tag} hue={hueOfTag(tag, colours)}>
                {tag}
              </TagPill>
            ))}
          </span>
        ) : (
          hit.context
        )
      }
    >
      <span className={ROW_TITLE}>
        <Marked text={hit.title} tokens={tokens} />
      </span>
      {snippet ? (
        <span className="truncate text-[12.5px] text-ink-3">
          <Marked text={snippet} tokens={tokens} />
        </span>
      ) : null}
    </RowShell>
  )
}
