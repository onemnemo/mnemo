import { useCallback, useEffect, useMemo, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Keycap } from "@/components/ui/keycap"
import { SearchField } from "@/components/ui/search-field"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import type { TranslateFn } from "@/i18n/types"
import { deleteKeybindOverride, fetchKeybinds, putKeybindOverride, resetKeybindOverrides } from "@/keybinds/api"
import { chordFromEvent, formatChord, isMac } from "@/keybinds/chord"
import { findConflicts } from "@/keybinds/conflicts"
import { isReservedChord, isReservedEvent } from "@/keybinds/reserved"
import { useKeybindStore } from "@/keybinds/store"
import type { Keybind } from "@/keybinds/types"
import { cn } from "@/lib/utils"
import { dialog } from "@/stores/dialog"

import { Section } from "../kit"

// Labels always resolve from this namespace.
const NS = "Keybinds"

const RECORD_ATTR = "data-keybind-record"

/** The server owns definitions and overrides. Every edit refetches the catalog. */
export function KeyboardPage() {
  const t = useT()
  const keybinds = useKeybindStore((s) => s.keybinds)
  const setKeybinds = useKeybindStore((s) => s.setKeybinds)

  const [query, setQuery] = useState("")
  const [recording, setRecording] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const arm = useCallback((actionId: string | null) => {
    setRefused(null)
    setRecording(actionId)
  }, [])

  const conflicts = useMemo(() => findConflicts(keybinds), [keybinds])
  const labels = useMemo(() => labelsFor(keybinds, t), [keybinds, t])
  const overrides = keybinds.filter((action) => action.isOverridden).length

  const sections = useMemo(() => groupByCategory(filterBy(keybinds, query, labels), t), [keybinds, query, labels, t])

  // Stable so the recorder listener is not re-subscribed on each render.
  const withRefresh = useCallback(
    async (work: () => Promise<void>) => {
      setBusy(true)
      try {
        await work()
        setKeybinds(await fetchKeybinds())
      } finally {
        setBusy(false)
      }
    },
    [setKeybinds],
  )

  async function resetAll() {
    const confirmed = await dialog.confirm({
      title: t(NS, "keybindManager.resetAll"),
      message: t("Settings", "KeyboardResetAllMessage"),
      confirmLabel: t(NS, "keybindManager.resetAll"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
    })
    if (confirmed) await withRefresh(resetKeybindOverrides)
  }

  // Capture phase so Ctrl+K reaches the row rather than the search it is bound to.
  useEffect(() => {
    if (!recording) return

    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === "Escape") {
        arm(null)
        return
      }
      const chord = chordFromEvent(event)
      if (!chord) return
      // The window guard swallows these before the keymap runs. Checking the event also refuses layouts that type r or p from another key.
      if (isReservedEvent(event, isMac)) {
        setRefused(chord)
        return
      }
      arm(null)
      void withRefresh(() => putKeybindOverride(recording, [{ kind: "Chord", chord }]))
    }

    // Presses on the arming control are left alone. Cancelling first would make its click re-arm at once.
    const onPointerDown = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest?.(`[${RECORD_ATTR}]`)) return
      arm(null)
    }

    document.addEventListener("keydown", onKey, true)
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => {
      document.removeEventListener("keydown", onKey, true)
      document.removeEventListener("pointerdown", onPointerDown, true)
    }
  }, [recording, arm, withRefresh])

  const conflicted = conflicts.size

  return (
    <>
      <div className="mt-6 flex items-center gap-1.5">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={t(NS, "keybindManager.searchPlaceholder")}
          className="h-[34px] min-w-0 flex-1"
        />
        <Button
          variant="ghost"
          size="md"
          disabled={busy || overrides === 0}
          onClick={() => void resetAll()}
          icon={<AppIcon name="rotate-ccw" size={14} strokeWidth={1.7} />}
        >
          {overrides > 0
            ? t("Settings", "KeyboardResetCountFormat", { 0: overrides })
            : t("Settings", "KeyboardReset")}
        </Button>
      </div>

      {conflicted > 0 ? (
        <div role="status" className="mt-3 flex items-center gap-3 rounded-[10px] bg-danger-wash px-3.5 py-2.5">
          <AppIcon name="triangle-alert" size={17} strokeWidth={1.8} className="shrink-0 text-danger" />
          <p className="text-[14px] leading-snug text-ink-2">
            {tPlural(t, "Settings", { one: "KeyboardConflictsOne", many: "KeyboardConflictsMany" }, conflicted)}
          </p>
        </div>
      ) : null}

      {sections.length === 0 ? (
        <p className="mt-8 text-center text-[14px] text-ink-3">{t("Settings", "KeyboardNoMatchFormat", { 0: query })}</p>
      ) : null}

      {sections.map(([category, actions]) => (
        <Section key={category} title={category}>
            {actions.map((action) => (
              <ActionRow
                key={action.actionId}
                action={action}
                label={labels.get(action.actionId) ?? action.actionId}
                clashesWith={(conflicts.get(action.actionId) ?? [])
                  .map((id) => labels.get(id) ?? id)
                  .join(", ")}
                recording={recording === action.actionId}
                refused={recording === action.actionId ? refused : null}
                busy={busy}
                onToggleRecord={() => arm(recording === action.actionId ? null : action.actionId)}
                onReset={() => void withRefresh(() => deleteKeybindOverride(action.actionId))}
              />
            ))}
        </Section>
      ))}
    </>
  )
}

function ActionRow({
  action,
  label,
  clashesWith,
  recording,
  refused,
  busy,
  onToggleRecord,
  onReset,
}: {
  action: Keybind
  label: string
  clashesWith: string
  recording: boolean
  refused: string | null
  busy: boolean
  onToggleRecord: () => void
  onReset: () => void
}) {
  const t = useT()
  const chord = action.bindings.find((b) => b.kind === "Chord" && b.chord)?.chord ?? null
  // An override stored before the recorder refused these still reads as bound.
  const reserved = chord !== null && isReservedChord(chord)

  // Editor chords dispatch from a keymap built without overrides. A rebind would never fire.
  const rebindable = action.module !== "editor"

  return (
    <div className="group/kb flex items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className={cn("truncate text-[14px] font-[550] text-ink", !action.enabled && "text-ink-3 line-through")}>
          {label}
        </p>
        {clashesWith ? (
          <p className="mt-0.5 flex items-center gap-1 text-[12.5px] text-danger">
            <AppIcon name="triangle-alert" size={12} strokeWidth={2} />
            {t("Settings", "KeyboardAlsoBoundFormat", { 0: clashesWith })}
          </p>
        ) : null}
        {reserved && chord ? (
          <p className="mt-0.5 flex items-center gap-1 text-[12.5px] text-danger">
            <AppIcon name="triangle-alert" size={12} strokeWidth={2} />
            {t("Settings", "KeyboardReservedBoundFormat", { 0: formatChord(chord) })}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          {...(rebindable ? { [RECORD_ATTR]: "" } : {})}
          data-keybind-recording={recording ? "" : undefined}
          onClick={rebindable ? onToggleRecord : undefined}
          disabled={busy || !rebindable}
          title={rebindable ? t(NS, "keybindManager.editShortcut") : t(NS, "keybindManager.editorScopeLocked")}
          className={cn(
            "flex h-7 items-center rounded-[7px] px-1.5 transition-colors disabled:opacity-45",
            recording ? "bg-frame-active shadow-[inset_0_0_0_1.5px_var(--accent)]" : "hover:bg-frame-hover",
            !rebindable && "hover:bg-transparent",
          )}
          style={{ transitionDuration: "var(--duration-fast)" }}
        >
          {recording && refused ? (
            <span className="px-1 text-[13px] font-medium text-danger">
              {t("Settings", "KeyboardReservedFormat", { 0: formatChord(refused) })}
            </span>
          ) : recording ? (
            <span className="px-1 text-[13px] font-medium text-ink">
              {t(NS, "keybindManager.editorPressShortcut")}
            </span>
          ) : (
            <Keycap flat chord={chord} muted={!action.enabled} />
          )}
        </button>

        {/* Stays enabled on a locked row so an override recorded before the lock can be reset. */}
        <button
          type="button"
          onClick={onReset}
          disabled={busy || !action.isOverridden}
          title={t(NS, "keybindManager.editorRestoreDefault")}
          aria-label={t(NS, "keybindManager.editorRestoreDefault")}
          className={cn(
            "flex size-7 items-center justify-center rounded-md text-ink-3 transition-opacity",
            "hover:bg-frame-hover hover:text-ink",
            action.isOverridden
              ? "opacity-0 group-hover/kb:opacity-100 focus-visible:opacity-100"
              : "pointer-events-none opacity-0",
          )}
        >
          <AppIcon name="rotate-ccw" size={14} strokeWidth={1.7} />
        </button>
      </div>
    </div>
  )
}

function labelsFor(keybinds: readonly Keybind[], t: TranslateFn): Map<string, string> {
  return new Map(keybinds.map((action) => [action.actionId, action.labelKey ? t(NS, action.labelKey) : action.actionId]))
}

function filterBy(keybinds: readonly Keybind[], query: string, labels: Map<string, string>): Keybind[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return [...keybinds]

  return keybinds.filter((action) => {
    const chords = action.bindings
      .filter((b) => b.kind === "Chord" && b.chord)
      .map((b) => formatChord(b.chord as string))
      .join(" ")
    return `${labels.get(action.actionId) ?? ""}\n${action.actionId}\n${chords}`
      .toLocaleLowerCase()
      .includes(needle)
  })
}

function groupByCategory(keybinds: readonly Keybind[], t: TranslateFn): [string, Keybind[]][] {
  const groups = new Map<string, Keybind[]>()
  for (const action of keybinds) {
    const category = action.categoryKey ? t(NS, action.categoryKey) : action.namespace
    const bucket = groups.get(category)
    if (bucket) bucket.push(action)
    else groups.set(category, [action])
  }
  return [...groups]
}
