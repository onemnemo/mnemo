import { AppIcon } from "@/components/icon/AppIcon"
import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { SelectControl } from "@/settings/components/controls/SelectControl"

import { draftLayoutName } from "../builtin-names"
import { marker, type CardTypeDraft, type CardTypeLayoutDraft } from "../card-types"
import { AREA, FIELD, PICK } from "./field-styles"

/**
 * Sentinel for the choice that stands for no condition, since a select cannot carry null. Written
 * so it is visible in the source and cannot be confused with a field id, which is always generated.
 */
const ALWAYS = "__always__"

/**
 * The cards a piece of material makes, one block per card. A card is two templates and, optionally,
 * a field it waits for: a card whose condition names an empty field is not made at all, which is
 * how one card type covers material that is sometimes fuller than at other times.
 */
export function CardTypeCards({
  draft,
  onPatchLayout,
  onRemoveLayout,
  onAddLayout,
}: {
  draft: CardTypeDraft
  onPatchLayout: (layoutId: string, patch: Partial<CardTypeLayoutDraft>) => void
  onRemoveLayout: (layoutId: string) => void
  onAddLayout: () => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const requiresChoices = [
    { value: ALWAYS, label: fc("CardTypesRequiresAlways") },
    ...draft.fields.map((field) => ({ value: field.id, label: field.name })),
  ]

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-ink-3">{fc("CardTypesCardsLabel")}</h3>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onAddLayout}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink"
        >
          <AppIcon name="common/plus" size={12} />
          <span>{fc("CardTypesAddCard")}</span>
        </button>
      </div>

      {/* The example is built from a real field rather than translated, so every language shows the
          same markers and the reader sees one their own type actually has. */}
      <p className="flex flex-wrap items-center gap-1.5 text-[11.5px] leading-[16px] text-ink-3">
        <span>{fc("CardTypesMarkersHint")}</span>
        <code className="rounded bg-canvas-sunken px-1 py-0.5 font-mono text-[11px] text-ink-2">
          {marker(draft.fields[0]?.name ?? "")}
        </code>
      </p>

      <div className="space-y-2.5">
        {draft.layouts.map((layout) => (
          <div key={layout.id} className="space-y-2 py-1">
            <div className="flex items-center gap-1.5">
              <input
                value={draftLayoutName(t, draft, layout.name)}
                onChange={(event) => onPatchLayout(layout.id, { name: event.target.value })}
                placeholder={fc("CardTypesCardNamePlaceholder")}
                aria-label={fc("CardTypesCardNamePlaceholder")}
                className={cn(FIELD, "flex-1 font-medium")}
              />
              <span className="shrink-0 text-[11.5px] text-ink-3">{fc("CardTypesRequiresLabel")}</span>
              <SelectControl
                value={layout.requires ?? ALWAYS}
                choices={requiresChoices}
                onChange={(next) => onPatchLayout(layout.id, { requires: next === ALWAYS ? null : next })}
                label={fc("CardTypesRequiresLabel")}
                className={cn(PICK, "min-w-[126px]")}
              />
              <IconButton
                icon="common/trash"
                iconSize={13}
                label={fc("CardTypesRemoveCard")}
                disabled={draft.layouts.length === 1}
                onClick={() => onRemoveLayout(layout.id)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <TemplateBox
                label={fc("ColFront")}
                value={layout.front}
                onChange={(next) => onPatchLayout(layout.id, { front: next })}
              />
              <TemplateBox
                label={fc("ColBack")}
                value={layout.back}
                onChange={(next) => onPatchLayout(layout.id, { back: next })}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function TemplateBox({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (next: string) => void
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] uppercase tracking-[0.04em] text-ink-3">{label}</span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        rows={2}
        spellCheck={false}
        className={AREA}
      />
    </label>
  )
}
