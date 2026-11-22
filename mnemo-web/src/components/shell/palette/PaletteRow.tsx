import type { CSSProperties, ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Keycap } from "@/components/ui/keycap"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { hueOfTag, useTagColours } from "@/notes/tags/tag-colours"
import type { CommandEntry, RankedChoice } from "@/search/commands"
import { segmentsAt, segmentsOf } from "@/search/mark"
import type { Hit } from "@/search/types"

import { howOf, type OpenHow } from "./open-how"

// Weight, not colour: a wash behind every match turns the list into a colour field.
export function Marked({ text, tokens, mark }: { text: string; tokens: readonly string[]; mark?: boolean }) {
  return segmentsOf(text, tokens).map((segment, i) =>
    segment.hit ? (
      mark ? (
        <mark key={i} className="rounded-[3px] bg-tone-amber-wash px-px text-ink">
          {segment.text}
        </mark>
      ) : (
        <b key={i} className="font-semibold text-ink">
          {segment.text}
        </b>
      )
    ) : (
      segment.text
    ),
  )
}

function MarkedAt({ text, idx }: { text: string; idx: readonly number[] }) {
  return segmentsAt(text, idx).map((segment, i) =>
    segment.hit ? (
      <b key={i} className="font-semibold text-ink">
        {segment.text}
      </b>
    ) : (
      segment.text
    ),
  )
}

function TagPill({ tag }: { tag: string }) {
  const hue = hueOfTag(tag, useTagColours())
  return (
    <span
      className="inline-flex items-center rounded-full bg-[oklch(0.62_0.14_var(--tag-hue)/0.16)] px-2 py-0.5 text-[12px] font-medium text-[oklch(0.78_0.12_var(--tag-hue))] [[data-theme=light]_&]:text-[oklch(0.42_0.13_var(--tag-hue))]"
      style={{ "--tag-hue": hue } as CSSProperties}
    >
      {tag}
    </span>
  )
}

interface ShellProps {
  id: string
  index: number
  active: boolean
  tall?: boolean
  disabled?: boolean
  onHover: (index: number) => void
  onPick: (index: number, how: OpenHow) => void
  leading: ReactNode
  trailing?: ReactNode
  /** Right-click items for the row, as the menu content. */
  menu?: ReactNode
  onMenuOpenChange?: (open: boolean) => void
  /** Called as the menu closes, to put focus back where the list is driven from. */
  onMenuClosed?: () => void
  children: ReactNode
}

function RowShell({ id, index, active, tall, disabled, onHover, onPick, leading, trailing, menu, onMenuOpenChange, onMenuClosed, children }: ShellProps) {
  const row = (
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-disabled={disabled || undefined}
      data-index={index}
      onPointerMove={() => !active && onHover(index)}
      onClick={(event) => onPick(index, howOf(event))}
      className={cn(
        "flex cursor-pointer items-center gap-3 rounded-[7px] px-2.5 transition-colors",
        tall ? "h-[52px]" : "h-9",
        active && "bg-frame-active",
        disabled && "opacity-50",
      )}
      style={{ transitionDuration: "var(--duration-instant)" }}
    >
      <span className="grid w-[17px] shrink-0 place-items-center text-ink-3">{leading}</span>
      <span className="flex min-w-0 flex-1 flex-col leading-[1.35]">{children}</span>
      {trailing ? <span className="max-w-[42%] shrink-0 truncate text-[13px] tabular-nums text-ink-3">{trailing}</span> : null}
    </div>
  )
  if (!menu) return row
  return (
    <ContextMenu onOpenChange={onMenuOpenChange}>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onMenuClosed?.()
        }}
      >
        {menu}
      </ContextMenuContent>
    </ContextMenu>
  )
}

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
      {hit.kind === "note" || hit.kind === "card" || hit.kind === "map" || hit.kind === "deck" ? (
        <ContextMenuItem icon="common/panel-right" onSelect={() => onPick(index, "peek")}>
          {t("App", "PeekOpenInSidePeek")}
        </ContextMenuItem>
      ) : null}
    </>
  )
}

const TITLE = "truncate text-[14px] tracking-[-0.006em] text-ink-2"

export function HitIcon({ hit, size = 17 }: { hit: Hit; size?: number }) {
  if (hit.kind === "note" && hit.emoji) {
    return (
      <span aria-hidden className="select-none leading-none" style={{ fontSize: size - 3 }}>
        {hit.emoji}
      </span>
    )
  }
  return hit.icon ? <AppIcon name={hit.icon} size={size} /> : null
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
      menu={hit.kind !== "route" && hit.href ? <HitMenu hit={hit} index={index} onPick={onPick} /> : undefined}
      trailing={
        showTags && hit.tags?.length ? (
          <span className="flex gap-1">
            {hit.tags.slice(0, 3).map((tag) => (
              <TagPill key={tag} tag={tag} />
            ))}
          </span>
        ) : (
          hit.context
        )
      }
    >
      <span className={TITLE}>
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
      <span className={TITLE}>
        <MarkedAt text={entry.label} idx={entry.match?.idx ?? []} />
      </span>
    </RowShell>
  )
}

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
      <span className={TITLE}>
        <MarkedAt text={choice.label} idx={idx} />
      </span>
    </RowShell>
  )
}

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
  return (
    <RowShell id={id} index={index} active={active} onHover={onHover} onPick={onPick} leading={<AppIcon name="hash" size={17} />} trailing={count}>
      <span className="flex">
        <TagPill tag={tag} />
      </span>
    </RowShell>
  )
}

export function SectionLabel({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={id} className="mb-0.5 mt-2.5 flex h-5 items-center px-2.5 text-[12px] font-medium text-ink-3 first:mt-1.5">{children}</div>
  )
}
