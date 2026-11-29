import { useEffect, useRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { MODAL_MENU_CLASS } from "@/components/ui/modal-menu"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { PresetDraft } from "../presets"

export function PresetSidebar({
  drafts,
  selectedKey,
  renamingKey,
  inUseKey,
  useFor,
  onSelect,
  onBeginRename,
  onCommitRename,
  onCancelRename,
  onCreate,
  onDelete,
}: {
  drafts: PresetDraft[]
  selectedKey: string | null
  renamingKey: string | null
  inUseKey: string | null
  useFor: { deckName: string | null; onUse: (key: string) => void } | null
  onSelect: (key: string) => void
  onBeginRename: (key: string) => void
  onCommitRename: (key: string, name: string) => void
  onCancelRename: () => void
  onCreate: () => void
  onDelete: (key: string) => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  return (
    <div className="flex w-[210px] shrink-0 flex-col border-r border-line-soft bg-canvas-sunken/60 px-2.5 pb-3 pt-3.5">
      <div className="px-1.5 pb-2 text-[12px] text-ink-3">{fc("ReviewSettingsPresetsLabel")}</div>

      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {drafts.map((draft) => (
          <PresetRow
            key={draft.key}
            draft={draft}
            selected={draft.key === selectedKey}
            renaming={draft.key === renamingKey}
            inUse={draft.key === inUseKey}
            useLabel={useFor ? (useFor.deckName ? fc("ReviewSettingsUseForDeck", { 0: useFor.deckName }) : fc("ReviewSettingsUseForThisDeck")) : null}
            onUse={() => useFor?.onUse(draft.key)}
            deckCountLabel={tPlural(
              t,
              "Flashcards",
              { one: "ReviewSettingsDeckCountOne", many: "ReviewSettingsDeckCountMany" },
              draft.deckCount,
            )}
            onSelect={() => onSelect(draft.key)}
            onBeginRename={() => onBeginRename(draft.key)}
            onCommitRename={(name) => onCommitRename(draft.key, name)}
            onCancelRename={onCancelRename}
            onDelete={() => onDelete(draft.key)}
          />
        ))}

        <button
          type="button"
          onClick={onCreate}
          className="mt-1 flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[13px] text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink"
        >
          <AppIcon name="common/plus" size={12} />
          <span>{fc("ReviewSettingsNewPreset")}</span>
        </button>
      </div>
    </div>
  )
}

function PresetRow({
  draft,
  selected,
  renaming,
  inUse,
  useLabel,
  onUse,
  deckCountLabel,
  onSelect,
  onBeginRename,
  onCommitRename,
  onCancelRename,
  onDelete,
}: {
  draft: PresetDraft
  selected: boolean
  renaming: boolean
  inUse: boolean
  useLabel: string | null
  onUse: () => void
  deckCountLabel: string
  onSelect: () => void
  onBeginRename: () => void
  onCommitRename: (name: string) => void
  onCancelRename: () => void
  onDelete: () => void
}) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)

  // The server refuses to drop Standard. A preset in use would orphan its deck.
  const canDelete = !draft.isStandard && draft.deckCount === 0

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="option"
          aria-selected={selected}
          tabIndex={0}
          // Selects on press for the right button too. The menu acts on the row it opened on.
          onPointerDown={() => !renaming && onSelect()}
          onDoubleClick={() => !renaming && onBeginRename()}
          onKeyDown={(event) => {
            if (renaming) return
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault()
              onSelect()
            }
          }}
          className={cn(
            "flex h-8 shrink-0 cursor-pointer items-center rounded-md px-2 transition-colors",
            !selected && "hover:bg-frame-hover",
            selected && "bg-frame-active",
          )}
        >
          {renaming ? (
            <RenameBox
              initial={draft.name}
              label={fc("RenameDeck")}
              onCommit={onCommitRename}
              onCancel={onCancelRename}
            />
          ) : (
            <>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-[13px]",
                  selected ? "font-medium text-ink" : "text-ink-2",
                )}
              >
                {draft.name}
              </span>
              {selected && !inUse && useLabel ? (
                <button
                  type="button"
                  aria-label={useLabel}
                  title={useLabel}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={onUse}
                  className="ml-2 h-6 shrink-0 cursor-pointer rounded-md px-2 text-[11.5px] font-medium text-ink shadow-[0_0_0_1px_var(--line)] transition-colors hover:bg-frame-hover"
                >
                  {fc("ReviewSettingsUse")}
                </button>
              ) : (
                <span
                  className={cn(
                    "ml-2 shrink-0 text-[11px] tabular-nums",
                    inUse ? "font-medium text-ink-2" : "text-ink-3",
                  )}
                >
                  {inUse ? fc("ReviewSettingsInUse") : deckCountLabel}
                </span>
              )}
            </>
          )}
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className={MODAL_MENU_CLASS}>
        <ContextMenuItem icon="flyout/rename" onSelect={onBeginRename}>
          {fc("RenameDeck")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem icon="common/trash" danger disabled={!canDelete} onSelect={onDelete}>
          {fc("ReviewSettingsDelete")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

// Marked as an inline editor. Escape then cancels the rename instead of the dialog.
function RenameBox({
  initial,
  label,
  onCommit,
  onCancel,
}: {
  initial: string
  label: string
  onCommit: (name: string) => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  // The blur after Enter or Escape must not commit a second time.
  const settled = useRef(false)

  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])

  return (
    <input
      ref={ref}
      data-inline-editor
      defaultValue={initial}
      aria-label={label}
      spellCheck={false}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={(event) => {
        if (settled.current) return
        settled.current = true
        onCommit(event.target.value)
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          settled.current = true
          onCommit(event.currentTarget.value)
        }
        if (event.key === "Escape") {
          settled.current = true
          onCancel()
        }
      }}
      className="h-6 w-full rounded-md bg-transparent px-1 text-[13px] text-ink shadow-[0_0_0_1px_var(--line)] outline-none focus:shadow-[0_0_0_1.5px_var(--solid)]"
    />
  )
}
