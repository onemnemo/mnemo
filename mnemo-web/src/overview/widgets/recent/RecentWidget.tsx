import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatSmart } from "@/lib/relative-date"

import { settingInt } from "../../config/encode"
import { Body, Head, ItemCard, ItemRow, useWidgetTitle } from "../../parts"
import { STRIP_CARDS, stripFrameless } from "../card-strip"
import { CardStrip } from "../CardStrip"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { StartRow } from "./StartRow"
import { useRecent } from "./useRecent"
import type { RecentRow } from "./rows"

/** A deck's own mark, an emoji a note carries, or the neutral glyph for the kind. */
function glyphFor(row: RecentRow, size: number): ReactNode {
  return (
    row.icon ?? <AppIcon name={row.kind === "note" ? "file-text" : "square-stack"} size={size} strokeWidth={1.6} />
  )
}

/** Notes and decks in one list, newest first. Rows open the thing they name. */
export function RecentWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const title = useWidgetTitle(manifest)

  const cards = stripFrameless(instance.size, renderColumns)
  const setting = settingInt(manifest, instance.settings, "count")
  // The fetch is bounded by the room as well as by the choice. Asking for six and drawing three is
  // wasted work.
  const room = cards ? STRIP_CARDS : instance.size.rows >= 2 ? 6 : 4
  const limit = Math.min(room, setting)
  const recent = useRecent(limit)

  const now = Date.now()
  const when = (row: RecentRow) => {
    const text = formatSmart(new Date(row.touchedAt), now, t, language)
    return text.charAt(0).toLocaleUpperCase(language) + text.slice(1)
  }

  const roomy = instance.size.rows >= 2 && renderColumns >= 2
  const listStart = { variant: roomy ? "tiles" : "compact", columns: renderColumns >= 2 ? 2 : 1 } as const

  if (cards) {
    return (
      <CardStrip
        title={title}
        icon="clock"
        state={recent.state}
        retry={recent.retry}
        loadingCards={limit}
        empty={<StartRow variant="tiles" columns={4} />}
      >
        {recent.rows.map((row) => (
          <ItemCard key={`${row.kind}-${row.id}`} glyph={glyphFor(row, 20)} title={row.title} meta={when(row)} href={row.href} />
        ))}
      </CardStrip>
    )
  }

  return (
    <Body>
      <Head title={title} icon="clock" />

      {recent.state === "loading" ? (
        <WidgetLoading rows={limit} />
      ) : recent.state === "error" ? (
        <WidgetError onRetry={recent.retry} />
      ) : recent.state === "empty" ? (
        <StartRow {...listStart} framed />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {recent.rows.map((row) => (
            <ItemRow key={`${row.kind}-${row.id}`} glyph={glyphFor(row, 16)} title={row.title} meta={when(row)} href={row.href} />
          ))}
        </div>
      )}
    </Body>
  )
}
