import { memo, useId } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { IconButton } from "@/components/ui/icon-button"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { useI18nStore } from "@/i18n/store"
import { formatDeleted } from "@/lib/deleted-date"
import { cn } from "@/lib/utils"

import { SelectStrip, STRIP_HOVER } from "../../flashcards/browse/components/SelectStrip"
import { kindIcon, kindLabel } from "../kinds"
import { expiresSoon, formatExpiresIn } from "../retention"
import type { TrashEntryDto } from "../types"
import { DestinationMenu } from "./DestinationMenu"
import { FOLDS_NARROW, SHOWS_ON_HOVER, TRASH_GRID } from "./grid"

/** One deleted thing: what it was, where it came from, when it went and how long is left. */
export const TrashRow = memo(function TrashRow({
  entry,
  now,
  busy,
  needsDestination,
  selected,
  anySelected,
  onToggle,
  onRestore,
  onPurge,
}: {
  entry: TrashEntryDto
  now: number
  busy: boolean
  /** Set once a restore answered that this entry has nowhere to go. */
  needsDestination: boolean
  selected: boolean
  /** True once any row is ticked, which keeps every checkbox showing. */
  anySelected: boolean
  onToggle: (id: string) => void
  onRestore: (entry: TrashEntryDto, destinationId?: string) => void
  onPurge: (entry: TrashEntryDto) => void
}) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const reasonId = useId()

  // A build without the module that owns the kind can still show the row, so somebody can see
  // what is being kept and can throw it away, but it cannot put it back.
  const unavailable = !entry.sourceAvailable
  const shown = selected

  const contained =
    entry.containedCount > 0
      ? tPlural(t, "Trash", { one: "ContainedOne", many: "ContainedMany" }, entry.containedCount)
      : null

  return (
    <div
      role="row"
      data-entry-id={entry.id}
      className={cn(
        TRASH_GRID,
        "group/r min-h-[46px] border-t border-line transition-colors duration-[var(--duration-fast)]",
        selected && "bg-[color-mix(in_oklab,var(--accent)_7%,transparent)]",
      )}
    >
      <span role="cell" className="grid self-stretch">
        <SelectStrip onToggle={() => onToggle(entry.id)} className="">
          <Checkbox
            label={t("Trash", "SelectRowFormat", { 0: entry.title })}
            checked={selected}
            onToggle={() => onToggle(entry.id)}
            className={cn(!selected && STRIP_HOVER, !selected && !anySelected && SHOWS_ON_HOVER)}
          />
        </SelectStrip>
      </span>
      <span role="cell" className="flex min-w-0 items-center gap-2.5 py-2 pr-2 font-[550]">
        <span role="img" aria-label={kindLabel(entry.kind, t)} className="grid shrink-0 place-items-center">
          <AppIcon name={kindIcon(entry.kind)} size={17} strokeWidth={1.6} className="text-ink-3" />
        </span>
        <span className="flex min-w-0 flex-col leading-[1.3]">
          <span className="truncate">{entry.title}</span>
          {contained ? <small className="truncate text-[12.5px] font-normal text-ink-3">{contained}</small> : null}
        </span>
      </span>
      <span role="cell" title={entry.origin ?? undefined} className={cn("truncate pr-3 text-ink-3", FOLDS_NARROW)}>
        {entry.origin ?? t("Trash", "TopLevel")}
      </span>
      <span role="cell" className="truncate text-ink-3">
        {formatDeleted(entry.deletedAt, now, language)}
      </span>
      <span role="cell" className={cn("tabular-nums", expiresSoon(entry.expiresAt, now) ? "font-medium text-danger" : "text-ink-3")}>
        {formatExpiresIn(entry.expiresAt, now, t)}
      </span>

      <span role="cell" className="flex shrink-0 items-center justify-end gap-1 pr-1">
        {needsDestination && !unavailable ? (
          <DestinationMenu label={t("Trash", "RestoreInto")} disabled={busy} onChoose={(id) => onRestore(entry, id)} />
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || unavailable}
            title={unavailable ? t("Trash", "SourceUnavailable") : undefined}
            aria-describedby={unavailable ? reasonId : undefined}
            onClick={() => onRestore(entry)}
            // Stays on the row under 760px, where there is no room for a hover to reveal it.
            className={cn(!shown && "@max-[760px]:opacity-100", !shown && SHOWS_ON_HOVER)}
          >
            {t("Trash", "Restore")}
          </Button>
        )}
        {unavailable ? (
          <span id={reasonId} className="sr-only">
            {t("Trash", "SourceUnavailable")}
          </span>
        ) : null}

        <IconButton
          icon="trash-2"
          iconSize={15}
          label={t("Trash", "DeleteForever")}
          disabled={busy}
          onClick={() => onPurge(entry)}
          className={cn("hover:text-danger", !shown && SHOWS_ON_HOVER)}
        />
      </span>
    </div>
  )
})
