import { AppIcon } from "@/components/icon/AppIcon"
import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { draftFieldHint, draftFieldName } from "../builtin-names"
import { OCCLUSION_GENERATOR } from "../../facts/generation"
import { OCCLUSION_BACK_FIELD, OCCLUSION_FRONT_FIELD, OCCLUSION_IMAGE_FIELD, OCCLUSION_MASKS_FIELD } from "../../facts/occlusion"
import type { CardTypeDraft, CardTypeFieldDraft } from "../card-types"
import { FIELD } from "./field-styles"

const OCCLUSION_FIELDS = [OCCLUSION_IMAGE_FIELD, OCCLUSION_FRONT_FIELD, OCCLUSION_BACK_FIELD, OCCLUSION_MASKS_FIELD]

/**
 * The fields a card type asks for, in the order the editor asks for them. The sort field is picked
 * here too, since it is a property of one of these rows rather than of the type as a whole.
 */
export function CardTypeFields({
  draft,
  onPatchField,
  onMoveField,
  onRemoveField,
  onAddField,
}: {
  draft: CardTypeDraft
  onPatchField: (fieldId: string, patch: Partial<CardTypeFieldDraft>) => void
  onMoveField: (fieldId: string, delta: number) => void
  onRemoveField: (fieldId: string) => void
  onAddField: () => void
}) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  // The occlusion generator reads these fields by id, so removing one would leave its material making no cards.
  const kept = draft.generator === OCCLUSION_GENERATOR ? OCCLUSION_FIELDS : []

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-ink-3">{fc("CardTypesFieldsLabel")}</h3>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onAddField}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink"
        >
          <AppIcon name="common/plus" size={12} />
          <span>{fc("CardTypesAddField")}</span>
        </button>
      </div>

      <div className="space-y-1.5">
        {draft.fields.map((field, index) => (
          <div key={field.id} className="flex items-center gap-1.5">
            <input
              value={draftFieldName(t, draft, field.name)}
              onChange={(event) => onPatchField(field.id, { name: event.target.value })}
              placeholder={fc("CardTypesFieldNamePlaceholder")}
              aria-label={fc("CardTypesFieldNamePlaceholder")}
              className={cn(FIELD, "w-[168px] shrink-0")}
            />
            <input
              value={draftFieldHint(t, draft, field.hint)}
              onChange={(event) => onPatchField(field.id, { hint: event.target.value })}
              placeholder={fc("CardTypesFieldHintPlaceholder")}
              aria-label={fc("CardTypesFieldHintPlaceholder")}
              className={cn(FIELD, "flex-1")}
            />

            <IconButton
              icon="arrow-up"
              iconSize={13}
              label={fc("CardTypesMoveUp")}
              disabled={index === 0}
              onClick={() => onMoveField(field.id, -1)}
            />
            <IconButton
              icon="arrow-down"
              iconSize={13}
              label={fc("CardTypesMoveDown")}
              disabled={index === draft.fields.length - 1}
              onClick={() => onMoveField(field.id, 1)}
            />
            <IconButton
              icon="common/trash"
              iconSize={13}
              label={fc("CardTypesRemoveField")}
              disabled={draft.fields.length === 1 || kept.includes(field.id)}
              onClick={() => onRemoveField(field.id)}
            />
          </div>
        ))}
      </div>
    </section>
  )
}
