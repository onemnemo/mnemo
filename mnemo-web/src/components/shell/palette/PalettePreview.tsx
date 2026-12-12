import type { ReactNode } from "react"

import type { DeckSummaryDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Skeleton } from "@/components/ui/skeleton"
import { formatCount, tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { formatRelative } from "@/lib/relative-date"
import { cn } from "@/lib/utils"
import type { CommandEntry } from "@/search/commands"
import { canOpenInTab, type Hit } from "@/search/types"

import { hitTitle } from "./rows/hit-title"
import { HitIcon } from "./rows/HitIcon"
import { Marked } from "./rows/Marked"
import { useNotePreview, type NotePreview } from "./useNotePreview"

const WHERE = "block truncate text-[12.5px] text-ink-3"
const HEADING = "mb-3.5 mt-1 flex items-center gap-[9px] text-[20px] font-bold leading-[1.3] tracking-[-0.012em] text-ink"

interface PalettePreviewProps {
  hit: Hit | null
  command: CommandEntry | null
  tokens: readonly string[]
  decks: readonly DeckSummaryDto[]
  canPeek: boolean
  onPeek: () => void
  onNewTab: () => void
  onStudy: (deckId: string) => void
}

export function PalettePreview({ hit, command, tokens, decks, canPeek, onPeek, onNewTab, onStudy }: PalettePreviewProps) {
  const t = useT()
  const openable = hit !== null && canOpenInTab(hit)
  // Kept above the keyed body so the settle delay survives moving between rows.
  const note = useNotePreview(hit?.kind === "note" ? hit.entityId : null)

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[46px] shrink-0 items-center justify-end gap-0.5 px-2.5">
        {canPeek ? <IconButton icon="common/panel-right" label={t("App", "PeekOpenInSidePeek")} onClick={onPeek} /> : null}
        {openable ? <IconButton icon="external-link" label={t("Sidebar", "OpenInNewTab")} onClick={onNewTab} /> : null}
      </div>
      <div key={hit?.id ?? command?.command.id ?? "none"} className="animate-fade-in min-h-0 flex-1 overflow-hidden px-5 pb-5">
        {hit?.kind === "note" ? <NoteBody hit={hit} tokens={tokens} note={note} /> : null}
        {hit?.kind === "card" ? <CardBody hit={hit} tokens={tokens} /> : null}
        {hit?.kind === "deck" ? <DeckBody hit={hit} deck={decks.find((deck) => deck.id === hit.entityId)} onStudy={onStudy} /> : null}
        {hit?.kind === "map" ? <MapBody hit={hit} tokens={tokens} /> : null}
        {hit?.kind === "database" ? <DatabaseBody hit={hit} /> : null}
        {!hit && command ? <CommandBody entry={command} /> : null}
      </div>
    </div>
  )
}

function CommandBody({ entry }: { entry: CommandEntry }) {
  return (
    <div className="flex flex-col items-start">
      <span className="mb-4 mt-1.5 grid size-11 place-items-center rounded-[11px] bg-canvas text-ink-2 shadow-[0_0_0_1px_var(--line)]">
        <AppIcon name={entry.command.icon} size={22} />
      </span>
      <h3 className="text-[20px] font-bold leading-[1.3] tracking-[-0.012em] text-ink">{entry.label}</h3>
    </div>
  )
}

function Edited({ at }: { at: number | undefined }) {
  const t = useT()
  if (at === undefined) return null
  const text = t("GlobalSearch", "PreviewEditedFormat", { 0: formatRelative(new Date(at), Date.now(), t) })
  return <p className="mt-4 text-[12.5px] text-ink-3">{text}</p>
}

function Title({ hit }: { hit: Hit }) {
  const t = useT()
  return (
    <h3 className={HEADING}>
      {(hit.kind === "note" || hit.kind === "database") && hit.emoji ? <span className="w-6 text-[22px]">{hit.emoji}</span> : <HitIcon hit={hit} size={20} />}
      <span className="min-w-0 truncate">{hitTitle(hit, t)}</span>
    </h3>
  )
}

function Where({ hit }: { hit: Hit }) {
  const where = hit.place ?? hit.context
  return where ? <span className={WHERE}>{where}</span> : null
}

function DatabaseBody({ hit }: { hit: Hit }) {
  return (
    <>
      <Where hit={hit} />
      <Title hit={hit} />
      <Edited at={hit.touchedAt} />
    </>
  )
}

function NoteBody({ hit, tokens, note }: { hit: Hit; tokens: readonly string[]; note: NotePreview }) {
  const t = useT()
  return (
    <>
      <Where hit={hit} />
      <Title hit={hit} />
      {note.status === "ready" ? (
        <p className="m-0 line-clamp-[14] whitespace-pre-line text-[13.5px] leading-[1.65] text-ink-2">
          <Marked mark text={note.text} tokens={tokens} />
        </p>
      ) : note.status === "empty" ? (
        <p className="m-0 text-[13.5px] text-ink-3">{t("GlobalSearch", "PreviewEmptyPage")}</p>
      ) : hit.snippet ? (
        <p className="m-0 text-[13.5px] leading-[1.65] text-ink-2">
          <Marked mark text={hit.snippet} tokens={tokens} />
        </p>
      ) : note.status === "error" ? (
        <p className="m-0 text-[13.5px] text-ink-3">{t("GlobalSearch", "PreviewFailed")}</p>
      ) : (
        <div className="flex flex-col gap-2.5" aria-hidden>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-11/12" />
          <Skeleton className="h-3.5 w-4/5" />
        </div>
      )}
      <Edited at={hit.touchedAt} />
    </>
  )
}

function CardBody({ hit, tokens }: { hit: Hit; tokens: readonly string[] }) {
  return (
    <>
      <div className="max-h-full overflow-hidden whitespace-pre-line rounded-xl bg-surface-float px-[18px] py-[18px] text-[14.5px] leading-[1.55] text-ink shadow-[0_0_0_1px_var(--line)]">
        <Marked mark text={hit.front ?? hit.title} tokens={tokens} />
        {hit.back ? (
          <div className="mt-3.5 border-t border-line pt-3.5 text-ink-2">
            <Marked mark text={hit.back} tokens={tokens} />
          </div>
        ) : null}
      </div>
      {hit.context ? <p className="mt-4 text-[13px] text-ink-3">{hit.context}</p> : null}
    </>
  )
}

function DeckBody({ hit, deck, onStudy }: { hit: Hit; deck: DeckSummaryDto | undefined; onStudy: (deckId: string) => void }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const due = deck?.dueCounts
  const stats: Array<{ key: string; value: number; tone: string }> = [
    { key: "ColNew", value: due?.new ?? 0, tone: "text-state-new" },
    { key: "ColLearn", value: due?.learning ?? 0, tone: "text-state-learn" },
    { key: "ColDue", value: due?.due ?? 0, tone: "text-state-due" },
  ]
  return (
    <>
      {hit.context ? <span className={WHERE}>{hit.context}</span> : null}
      <Title hit={hit} />
      {deck ? (
        <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            {stats.map((stat) => (
              <div key={stat.key} className="flex flex-col leading-tight">
                <b className={cn("text-[26px] font-bold tabular-nums tracking-[-0.02em]", stat.value > 0 ? stat.tone : "text-ink-4")}>
                  {formatCount(stat.value)}
                </b>
                <small className="text-[12.5px] text-ink-3">{fc(stat.key)}</small>
              </div>
            ))}
          </div>
          <p className="mb-4 text-[12.5px] text-ink-3">
            <span className="block">
              {tPlural(t, "GlobalSearch", { one: "PreviewCardsOne", many: "PreviewCardsMany" }, deck.totalCards)}
            </span>
            <span className="block">
              {deck.lastStudied
                ? fc("DeckLastStudiedFormat", { 0: formatRelative(deck.lastStudied, Date.now(), t) })
                : fc("DeckNeverStudied")}
            </span>
          </p>
          {due && due.total > 0 ? (
            <Button size="sm" icon={<AppIcon name="common/play-filled" size={13} />} onClick={() => onStudy(deck.id)}>
              {t("GlobalSearch", "PreviewStudy")}
            </Button>
          ) : (
            <Button size="sm" variant="quiet" disabled>
              {t("GlobalSearch", "PreviewNothingDue")}
            </Button>
          )}
        </>
      ) : null}
    </>
  )
}

function MapBody({ hit, tokens }: { hit: Hit; tokens: readonly string[] }) {
  const t = useT()
  return (
    <>
      {hit.context ? <span className={WHERE}>{hit.context}</span> : null}
      <Title hit={hit} />
      {hit.snippet ? (
        <Labelled label={t("GlobalSearch", "PreviewMatchingNode")}>
          <Marked mark text={hit.snippet} tokens={tokens} />
        </Labelled>
      ) : null}
      <Edited at={hit.touchedAt} />
    </>
  )
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[12px] font-medium text-ink-3">{label}</p>
      <p className="m-0 text-[13.5px] leading-[1.65] text-ink-2">{children}</p>
    </div>
  )
}
