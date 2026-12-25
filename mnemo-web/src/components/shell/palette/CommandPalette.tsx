import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { navigate, navigateTo } from "@/app/router"
import { canonicalRoute } from "@/app/tabs/route"
import { tabs } from "@/app/tabs/store"
import { AppIcon } from "@/components/icon/AppIcon"
import { KEYCAP_HAIRLINE } from "@/components/ui/keycap"
import { TagPill } from "@/components/ui/tag-pill"
import { useDecksQuery } from "@/flashcards/api"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { isMac } from "@/keybinds/chord"
import { firstChord, useKeybindStore } from "@/keybinds/store"
import { useModalOpen } from "@/lib/modal-open"
import { cn } from "@/lib/utils"
import { hueOfTag, useTagColours } from "@/notes/tags/tag-colours"
import { openDeckInPeek, openMapInPeek, openNoteInPeek, usePeekStore } from "@/peek/store"
import {
  availableCommands,
  commandSections,
  COMMANDS,
  createMatches,
  rankChoices,
  SUGGESTED,
  type Command,
  type CommandEntry,
  type CommandGroup,
  type RankedChoice,
} from "@/search/commands"
import { backspaceStep, escapeStep, leadsIntoCommands, leaveStep, type LeaveStep, type PaletteView } from "@/search/flow"
import { fetchCardView, warmSearch } from "@/search/host"
import { activeIndex, hasFilters, NO_COUNTS, NO_FILTERS, searchView, settledActive, taggedPages, tagList, tagView, tokensOf, type Filters } from "@/search/model"
import { readRecent, resolveRecent } from "@/search/recent"
import { scopeFor } from "@/search/score"
import { canOpenInTab, canPeek, type GroupKey, type Hit, type Scope } from "@/search/types"
import { useHostSearch } from "@/search/useHostSearch"
import { useSearchPool } from "@/search/useSearchPool"
import { usePaletteStore } from "@/stores/palette"

import { howOf, type OpenHow } from "./open-how"
import { PALETTE_LAYER_CLASS } from "./palette-layer"
import { PaletteFilters } from "./PaletteFilters"
import { PalettePreview } from "./PalettePreview"
import { ChoiceRow } from "./rows/ChoiceRow"
import { CommandRow } from "./rows/CommandRow"
import { HitRow } from "./rows/HitRow"
import { SectionLabel } from "./rows/SectionLabel"
import { TagRow } from "./rows/TagRow"
import { useCommandRunner } from "./useCommandRunner"

const GROUP_LABEL: Record<GroupKey | CommandGroup, string> = {
  note: "GroupNotes",
  card: "GroupCards",
  deck: "GroupDecks",
  map: "GroupMaps",
  database: "GroupDatabases",
  route: "GroupGoTo",
  recent: "GroupRecent",
  create: "GroupCreate",
  study: "GroupStudy",
  goto: "GroupGoTo",
  appearance: "GroupAppearance",
}

type Row =
  | { k: "hit"; key: string; hit: Hit }
  | { k: "command"; key: string; entry: CommandEntry; count?: number }
  | { k: "choice"; key: string; ranked: RankedChoice }
  | { k: "tag"; key: string; tag: string; count: number }

interface Section {
  key: string
  label?: string
  rows: Row[]
}

export function CommandPalette() {
  const open = usePaletteStore((s) => s.open)
  // Opening the palette mounts the body. The body loads the lists.
  return open ? <PaletteBody /> : null
}

function PaletteBody() {
  const t = useT()
  const gs = (key: string, params?: Record<string, string | number>) => t("GlobalSearch", key, params)
  const close = () => usePaletteStore.getState().setOpen(false)
  const listId = useId()

  const storeMode = usePaletteStore((s) => s.mode)
  const [view, setView] = useState<PaletteView>(() => (storeMode === "commands" ? { kind: "commands" } : { kind: "search" }))
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState<Scope>(null)
  const storeTag = usePaletteStore((s) => s.tag)
  const [tagFilter, setTagFilter] = useState<string | null>(storeTag)
  const colours = useTagColours()
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [now] = useState(() => Date.now())
  const [recentRefs] = useState(readRecent)
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useModalOpen(true)
  const listRef = useRef<HTMLDivElement>(null)
  const menuOpen = useRef(false)
  const scrimFoundMenu = useRef(false)

  const pool = useSearchPool()
  const decks = useDecksQuery()
  const runner = useCommandRunner()
  const byAction = useKeybindStore((s) => s.byAction)

  const searching = view.kind === "search"
  const trimmed = query.trim()
  const hasDatabases = useMemo(() => pool.hits.some((hit) => hit.kind === "database"), [pool.hits])
  const plain = searching && !scope && !tagFilter
  const host = useHostSearch(plain ? query : "")
  const tokens = useMemo(() => tokensOf(query), [query])

  useEffect(() => {
    warmSearch()
    // Deferred until after paint since the browser hands focus back to what had it.
    const handle = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(handle)
  }, [])

  useEffect(() => {
    setView((current) => {
      if ((storeMode === "commands") === (current.kind !== "search")) return current
      return storeMode === "commands" ? { kind: "commands" } : { kind: "search" }
    })
  }, [storeMode])

  useEffect(() => {
    usePaletteStore.getState().setMode(view.kind === "search" ? "search" : "commands")
  }, [view.kind])

  useEffect(() => {
    if (!storeTag) return
    setTagFilter(storeTag)
    setScope(null)
    setView({ kind: "search" })
  }, [storeTag])

  const tagged = useMemo(() => (tagFilter ? taggedPages(pool.hits, tagFilter, "") : []), [pool.hits, tagFilter])

  const results = useMemo(
    () =>
      plain && trimmed
        ? searchView({ pool: pool.hits, hidden: pool.hidden, host: host.answer, query, filters, now })
        : null,
    [plain, trimmed, pool.hits, pool.hidden, host.answer, query, filters, now],
  )

  const sections = useMemo<Section[]>(() => {
    const hitRows = (hits: Hit[]): Row[] => hits.map((hit) => ({ k: "hit", key: hit.id, hit }))
    const entries: CommandEntry[] = availableCommands(COMMANDS, { hasDecks: pool.hasDecks }).map((command) => ({
      command,
      label: t(command.label[0], command.label[1]),
      chord: (command.chordAction && firstChord(byAction[command.chordAction])) || null,
      disabled: command.id === "cram" && runner.choices("decks").length === 0 ? t("GlobalSearch", "PreviewNothingDue") : undefined,
    }))
    const commandRows = (list: CommandEntry[]): Row[] =>
      list.map((entry) => ({
        k: "command",
        key: `command:${entry.command.id}`,
        entry,
        count: entry.command.id === "study" && runner.due > 0 ? runner.due : undefined,
      }))

    if (view.kind === "choose") {
      const ranked = rankChoices(runner.choices(view.command.choice ?? "theme"), query)
      return ranked.length > 0
        ? [{ key: "choices", rows: ranked.map((entry) => ({ k: "choice", key: `choice:${entry.choice.value}`, ranked: entry })) }]
        : []
    }
    if (view.kind === "commands") {
      return commandSections(entries, query).map((section) => ({
        key: section.group ?? "ranked",
        label: section.group ? t("GlobalSearch", GROUP_LABEL[section.group]) : undefined,
        rows: commandRows(section.entries),
      }))
    }
    if (searching && tagFilter) {
      const hits = taggedPages(pool.hits, tagFilter, query)
      return hits.length > 0 ? [{ key: "tagged", rows: hitRows(hits) }] : []
    }
    if (scope === "tags" && !trimmed) {
      const counts = tagList(pool.hits).map((entry): Row => ({ k: "tag", key: `tag:${entry.tag}`, tag: entry.tag, count: entry.count }))
      return counts.length > 0 ? [{ key: "tags", rows: counts }] : []
    }
    if (scope === "tags") {
      return tagView(pool.hits, query).map((group) => ({ key: group.key, label: t("GlobalSearch", GROUP_LABEL[group.key]), rows: hitRows(group.hits) }))
    }
    if (!trimmed) {
      const recent = resolveRecent(recentRefs, pool.hits)
      const suggested = SUGGESTED.flatMap((id) => entries.filter((entry) => entry.command.id === id))
      return [
        ...(recent.length > 0 ? [{ key: "recent", label: t("GlobalSearch", "GroupRecent"), rows: hitRows(recent) }] : []),
        ...(suggested.length > 0 ? [{ key: "suggested", label: t("GlobalSearch", "GroupSuggested"), rows: commandRows(suggested) }] : []),
      ]
    }
    const found = (results?.groups ?? []).map((group) => ({ key: group.key, label: t("GlobalSearch", GROUP_LABEL[group.key]), rows: hitRows(group.hits) }))
    // No create row while the host search is pending. Return could create a page just before a result appears.
    const create = host.pending || filters.chip || hasFilters(filters) ? [] : createMatches(entries, trimmed)
    return create.length > 0 ? [...found, { key: "create", label: t("GlobalSearch", "GroupCreate"), rows: commandRows(create) }] : found
  }, [view, scope, tagFilter, searching, query, trimmed, pool.hits, pool.hasDecks, recentRefs, results, host.pending, filters, runner, byAction, t])

  const flat = useMemo(() => sections.flatMap((section) => section.rows), [sections])
  const keys = useMemo(() => flat.map((row) => row.key), [flat])
  const at = activeIndex(keys, activeKey)
  const active = at >= 0 ? flat[at] : undefined
  const autoActive = Boolean(trimmed) || Boolean(scope) || Boolean(tagFilter)

  // A create row is highlighted only while there are no results. The highlight moves to a result that arrives.
  // Return would otherwise create something.
  const settledOn = useRef<string | null>(null)
  useEffect(() => {
    const givesWay = searching && activeKey !== null && activeKey === settledOn.current && activeKey.startsWith("command:")
    const next = settledActive(keys, givesWay ? null : activeKey, autoActive)
    if (next === activeKey) return
    settledOn.current = next
    setActiveKey(next)
  }, [keys, activeKey, autoActive, searching])

  useEffect(() => {
    if (at >= 0) listRef.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at, flat])

  function refocus(): void {
    inputRef.current?.focus()
  }

  function enter(next: PaletteView): void {
    setView(next)
    setQuery("")
    setActiveKey(null)
    refocus()
  }

  function changeFilters(patch: Partial<Filters>): void {
    setFilters((current) => ({ ...current, ...patch }))
    setActiveKey(null)
  }

  async function peekCard(hit: Hit): Promise<void> {
    try {
      const view = await fetchCardView(hit.entityId)
      usePeekStore.getState().openPeek({
        kind: "card",
        id: hit.entityId,
        deckId: hit.deckId ?? view.card.deckId,
        deckName: hit.context ?? "",
        view,
      })
    } catch {
      if (hit.href) navigateTo(hit.href)
    }
  }

  function openHit(hit: Hit, how: OpenHow): void {
    close()
    if (how === "peek" && hit.kind === "note") openNoteInPeek(hit.entityId)
    else if (how === "peek" && hit.kind === "card") void peekCard(hit)
    else if (how === "peek" && hit.kind === "map") openMapInPeek(hit.entityId)
    else if (how === "peek" && hit.kind === "deck") openDeckInPeek(hit.entityId)
    else if (how === "tab" && canOpenInTab(hit)) tabs.openBeside(canonicalRoute(hit.href))
    else if (hit.href) navigateTo(hit.href)
  }

  function runRow(row: Row | undefined, how: OpenHow): void {
    if (!row) return
    if (row.k === "hit") return openHit(row.hit, how)
    if (row.k === "tag") {
      // A tag that only decks have matches no pages. It is searched as text.
      const pages = taggedPages(pool.hits, row.tag, "").length > 0
      setTagFilter(pages ? row.tag : null)
      setScope(null)
      setQuery(pages ? "" : row.tag)
      setActiveKey(null)
      refocus()
      return
    }
    if (row.k === "choice") {
      if (view.kind !== "choose") return
      close()
      return runner.run(view.command.id, row.ranked.choice.value)
    }
    if (row.entry.disabled) return
    const command: Command = row.entry.command
    if (command.choice) return enter({ kind: "choose", command })
    close()
    runner.run(command.id)
  }

  function leave(step: LeaveStep): void {
    if (step === "clear-scope") {
      setScope(null)
      setQuery("")
      setActiveKey(null)
      refocus()
    } else enter(step === "back-to-commands" ? { kind: "commands" } : { kind: "search" })
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      // A menu that closed on this press already marked the event handled.
      const step = escapeStep(view, scope, event.defaultPrevented)
      if (step === "close-picker") return
      event.preventDefault()
      if (step === "close") close()
      else leave(step)
      return
    }
    if (event.key === "Tab" && !(event.target as HTMLElement).closest('[role="menu"]')) {
      const stops = [...(dialog?.querySelectorAll<HTMLElement>('input, button, [tabindex="0"]') ?? [])].filter(
        (node) => !node.hasAttribute("disabled") && node.tabIndex >= 0,
      )
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1]
      if (stops.length > 0 && event.target === edge) {
        event.preventDefault()
        stops[event.shiftKey ? stops.length - 1 : 0].focus()
      }
      return
    }
    if (event.target !== inputRef.current) return

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (flat.length === 0) return
      const down = event.key === "ArrowDown"
      const next = at < 0 ? (down ? 0 : flat.length - 1) : (at + (down ? 1 : -1) + flat.length) % flat.length
      settledOn.current = null
      setActiveKey(flat[next].key)
    } else if (event.key === "Enter") {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
      event.preventDefault()
      runRow(active, howOf(event))
    } else if (event.key === "Backspace") {
      if (tagFilter && searching && !query) {
        event.preventDefault()
        clearTagFilter()
        return
      }
      const step = backspaceStep(view, scope, query)
      if (!step) return
      event.preventDefault()
      leave(step)
    }
  }

  function clearTagFilter(): void {
    setTagFilter(null)
    setActiveKey(null)
    refocus()
  }

  function onChange(value: string): void {
    setActiveKey(null)
    if (leadsIntoCommands(view, scope, query, value)) {
      setView({ kind: "commands" })
      setQuery(value.slice(1))
      return
    }
    if (view.kind === "search" && !scope && !tagFilter && !query) {
      const next = scopeFor(value.slice(0, 1))
      if (next) {
        setScope(next)
        setQuery(value.slice(1))
        return
      }
    }
    setQuery(value)
  }

  const activeHit = active?.k === "hit" ? active.hit : null
  const openable = searching && activeHit !== null && canOpenInTab(activeHit)
  const peekable = searching && activeHit !== null && canPeek(activeHit)
  const token =
    view.kind === "commands" ? gs("TokenCommands") : view.kind === "choose" ? t(view.command.label[0], view.command.label[1]).replace(/…$/, "") : scope === "tags" ? t("GlobalSearch", "ScopeTags") : null
  const placeholder =
    view.kind === "commands"
      ? gs("PlaceholderCommands")
      : view.kind === "choose"
        ? gs("PlaceholderChoose")
        : tagFilter
          ? tPlural(t, "GlobalSearch", "SearchInPages", tagged.length)
          : t("Topbar", "SearchPlaceholder")

  const searched = view.kind !== "search" || Boolean(trimmed) || Boolean(scope) || Boolean(tagFilter)
  const none =
    flat.length > 0 || !searched
      ? null
      : !trimmed
        ? gs("NoResults")
        : gs(view.kind === "commands" ? "NoCommandsFor" : "NoResultsFor", { 0: trimmed })

  let index = -1
  const rowProps = (row: Row) => {
    index += 1
    return {
      id: `${listId}-${index}`,
      index,
      active: index === at,
      onHover: (i: number) => {
        settledOn.current = null
        setActiveKey(flat[i].key)
      },
      onPick: (i: number, how: OpenHow) => runRow(flat[i], how),
      key: row.key,
    }
  }

  const rows = (list: Row[]): ReactNode =>
    list.map((row) => {
      const { key, ...props } = rowProps(row)
      if (row.k === "hit") {
        return (
          <HitRow
            key={key}
            {...props}
            hit={row.hit}
            tokens={tokens}
            showTags={scope === "tags" || Boolean(tagFilter && searching)}
            hideTag={searching ? (tagFilter ?? undefined) : undefined}
            placeBelow={Boolean(tagFilter && searching)}
            onMenuOpenChange={(open) => (menuOpen.current = open)}
            onMenuClosed={refocus}
          />
        )
      }
      if (row.k === "tag") return <TagRow key={key} {...props} tag={row.tag} count={row.count} />
      if (row.k === "command") return <CommandRow key={key} {...props} entry={row.entry} count={row.count} />
      return <ChoiceRow key={key} {...props} ranked={row.ranked} />
    })

  return createPortal(
    <div className={cn(PALETTE_LAYER_CLASS, "fixed inset-0 flex justify-center px-6 pt-[72px]")}>
      <div
        className="animate-scrim-in absolute inset-0 bg-scrim"
        onPointerDownCapture={() => (scrimFoundMenu.current = menuOpen.current)}
        onClick={() => {
          const onlyMenu = scrimFoundMenu.current
          scrimFoundMenu.current = false
          if (!onlyMenu) close()
        }}
      />

      <div
        ref={setDialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("Topbar", "SearchLabel")}
        onKeyDown={onKeyDown}
        className={cn(
          "animate-dialog-in relative flex w-[880px] max-w-full flex-col overflow-hidden rounded-dialog bg-surface-float text-[14px] text-ink shadow-pop",
          view.kind === "choose" ? "h-max max-h-[calc(100vh-96px)]" : "h-[560px] max-h-[calc(100vh-96px)]",
        )}
      >
        <div className="flex h-14 shrink-0 items-center gap-3 pl-5 pr-[18px] text-ink-3">
          <AppIcon name="search" size={19} />

          {searching && tagFilter ? (
            <TagPill hue={hueOfTag(tagFilter, colours)} className="h-[26px] shrink-0 gap-1 pl-2 pr-1 text-[13.5px]">
              {tagFilter}
              <button
                type="button"
                tabIndex={-1}
                aria-label={gs("TagFilterRemoveFormat", { 0: tagFilter })}
                onClick={clearTagFilter}
                className="grid size-[18px] place-items-center rounded-[4px] opacity-70 hover:bg-frame-hover hover:opacity-100"
              >
                <AppIcon name="common/x" size={12} />
              </button>
            </TagPill>
          ) : null}

          {token ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`${token}, ${t("Common", "Close")}`}
              onClick={() => {
                const step = leaveStep(view, scope)
                if (step) leave(step)
              }}
              className="inline-flex h-[26px] shrink-0 items-center whitespace-nowrap rounded-md bg-frame-active px-2.5 text-[13.5px] font-medium text-ink"
            >
              {token}
            </button>
          ) : null}

          <input
            ref={inputRef}
            role="combobox"
            aria-label={t("Topbar", "SearchLabel")}
            aria-expanded
            aria-controls={`${listId}-list`}
            aria-activedescendant={active ? `${listId}-${at}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-ink-3"
          />

          <kbd className={cn("shrink-0 rounded-md px-1.5 py-1 font-sans text-[11px] text-ink-3", KEYCAP_HAIRLINE)}>Esc</kbd>
        </div>

        {plain ? (
          <PaletteFilters
            filters={filters}
            counts={results?.counts ?? NO_COUNTS}
            typed={Boolean(trimmed)}
            hasDatabases={hasDatabases}
            onChange={changeFilters}
            container={dialog}
            onRefocus={refocus}
          />
        ) : null}

        <div className="flex min-h-0 flex-1 border-t border-line">
          <div
            ref={listRef}
            id={`${listId}-list`}
            role="listbox"
            aria-label={gs("ResultsLabel")}
            className="scroll-thin min-w-0 flex-1 overflow-y-auto px-2 pb-2"
          >
            {sections.map((section) => (
              <div key={section.key} role={section.label ? "group" : undefined} aria-labelledby={section.label ? `${listId}-${section.key}` : undefined}>
                {section.label ? <SectionLabel id={`${listId}-${section.key}`}>{section.label}</SectionLabel> : <div className="h-1.5" />}
                {rows(section.rows)}
              </div>
            ))}

            {none ? <p className="m-0 px-2.5 py-8 text-center text-[13px] text-ink-3">{none}</p> : null}

            {host.pending ? (
              <p role="status" className="m-0 px-2.5 py-2 text-[12.5px] text-ink-3">
                {gs("Searching")}
              </p>
            ) : null}
          </div>

          {searching ? (
            <aside aria-label={gs("PreviewLabel")} className="w-[340px] shrink-0 overflow-hidden border-l border-line bg-frame max-[760px]:hidden">
              <PalettePreview
                hit={activeHit}
                command={active?.k === "command" ? active.entry : null}
                tokens={tokens}
                decks={decks.data ?? []}
                canPeek={peekable}
                onPeek={() => activeHit && openHit(activeHit, "peek")}
                onNewTab={() => activeHit && openHit(activeHit, "tab")}
                onStudy={(deckId) => {
                  close()
                  navigate("flashcard-session", deckId, "review", "due")
                }}
              />
            </aside>
          ) : null}
        </div>

        <footer className="flex h-[34px] shrink-0 items-center gap-5 border-t border-line px-[18px] text-[12.5px] text-ink-3">
          <Hint keys="↑↓">{gs("HintMove")}</Hint>
          <Hint keys="↵">{view.kind === "commands" ? gs("HintRun") : view.kind === "choose" ? gs("HintSelect") : gs("HintOpen")}</Hint>
          {openable ? <Hint keys={isMac ? "⌘ ↵" : "Ctrl ↵"}>{gs("HintNewTab")}</Hint> : null}
          {peekable ? <Hint keys="⇧ ↵">{t("App", "PeekLabel")}</Hint> : null}
          <div className="flex-1" />
          {searching ? <Hint keys=">">{gs("HintCommands")}</Hint> : null}
        </footer>
      </div>
    </div>,
    document.body,
  )
}

function Hint({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-[7px]">
      <kbd className={cn("rounded-sm px-1 py-px font-sans text-[11px] text-ink-2", KEYCAP_HAIRLINE)}>{keys}</kbd>
      {children}
    </span>
  )
}
