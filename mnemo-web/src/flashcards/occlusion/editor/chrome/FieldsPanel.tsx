import type { ReactNode } from "react"

import type { CardTypeDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { InfoTip } from "@/components/ui/info-tip"
import { Segmented } from "@/components/ui/segmented"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { localizeCardType } from "../../../cardtypes/builtin-names"
import { SHEET, SHEET_LABEL } from "../../../editor/components/sheet-styles"
import { TagEditor } from "../../../editor/components/TagEditor"
import type { CardLoss, FactDraft } from "../../../facts/fact-draft"
import {
  OCCLUSION_BACK_FIELD,
  OCCLUSION_FRONT_FIELD,
  OCCLUSION_MASKS_FIELD,
  occlusionFieldTooLong,
  type OcclusionMode,
} from "../../../facts/occlusion"
import type { OcclusionEditor } from "../useOcclusionEditor"
import { CardsList } from "./CardsList"
import { removalMessage } from "./removal"
import type { ActionChords } from "./useActionChords"

export interface FieldsPanelProps {
  type: CardTypeDto
  draft: FactDraft
  editor: OcclusionEditor
  chords: ActionChords
  loss: CardLoss
  width: number
  /** The Cards section only shows when there is room for it. */
  showCards: boolean
  renaming: string | null
  onRenaming: (maskId: string | null) => void
  onValue: (fieldId: string, value: string) => void
  onTags: (tags: string[]) => void
}

/** The fact's side panel: the cards, how they are studied, then Front, Back and tags. */
export function FieldsPanel(props: FieldsPanelProps) {
  const { type, draft, editor, loss } = props
  const t = useT()
  const shown = localizeCardType(t, type)
  const front = shown.fields.find((field) => field.id === OCCLUSION_FRONT_FIELD)
  const back = shown.fields.find((field) => field.id === OCCLUSION_BACK_FIELD)
  const count = editor.cards.length

  return (
    <aside
      aria-label={t("Flashcards", "OcclusionPanelLabel")}
      className="flex shrink-0 flex-col gap-4 overflow-y-auto px-4 pb-4"
      style={{ width: props.width }}
    >
      {props.showCards ? (
        <section className={cn("flex flex-col", count > 0 && "min-h-24 flex-1")}>
          <CardsHeading count={count} />
          {count > 0 ? (
            <CardsList editor={editor} chords={props.chords} renaming={props.renaming} onRenaming={props.onRenaming} />
          ) : (
            <p className="m-0 rounded-lg bg-frame p-3 text-[13.5px] text-ink-3">{t("Flashcards", "OcclusionCardsEmpty")}</p>
          )}
        </section>
      ) : null}

      <section>
        <Heading
          after={
            <InfoTip label={t("Flashcards", "OcclusionStudyMode")}>
              <b>{t("Flashcards", "OcclusionHideAll")}</b> {t("Flashcards", "OcclusionHideAllDetail")}
              <br />
              <b>{t("Flashcards", "OcclusionHideOne")}</b> {t("Flashcards", "OcclusionHideOneDetail")}
            </InfoTip>
          }
        >
          {t("Flashcards", "OcclusionStudyMode")}
        </Heading>
        <Segmented<OcclusionMode>
          label={t("Flashcards", "OcclusionStudyMode")}
          value={editor.document.mode}
          onChange={(mode) => editor.store.setMode(mode)}
          className="bg-canvas-sunken"
          options={[
            { value: "hideAll", label: t("Flashcards", "OcclusionHideAll") },
            { value: "hideOne", label: t("Flashcards", "OcclusionHideOne") },
          ]}
        />
      </section>

      <section className="flex flex-col gap-2">
        {front ? <TextSheet field={front} value={draft.values[front.id] ?? ""} onChange={props.onValue} /> : null}
        {back ? <TextSheet field={back} value={draft.values[back.id] ?? ""} onChange={props.onValue} /> : null}
      </section>

      {/* Delete on a tag chip removes a tag, not the selected masks. */}
      <div data-no-editor-keys="">
        <TagEditor tags={draft.tags} onChange={props.onTags} />
      </div>

      {count === 0 ? <div className="flex-1" /> : null}

      {editor.collisions.length > 0 ? <Notice danger>{t("Flashcards", "OcclusionCollisionNotice")}</Notice> : null}

      {occlusionFieldTooLong(draft.values[OCCLUSION_MASKS_FIELD]) ? (
        <Notice danger>{t("Flashcards", "OcclusionMasksTooLarge")}</Notice>
      ) : null}

      {loss.removed.length > 0 ? (
        <Notice testId="loss-note">{removalMessage(t, loss.removed, loss.kept)}</Notice>
      ) : null}
    </aside>
  )
}

/** "Cards" with how many there are, over the list in the panel and in the footer's popover. */
export function CardsHeading({ count }: { count: number }) {
  const t = useT()
  return (
    <Heading after={count > 0 ? <span className="font-medium tracking-normal text-ink-4 normal-case tabular-nums">{count}</span> : null}>
      {t("Flashcards", "OcclusionCardsLabel")}
    </Heading>
  )
}

/** The small caps heading over a panel section, with an optional trailing piece. */
export function Heading({ children, after }: { children: string; after?: ReactNode }) {
  return (
    <div className={cn("flex h-8 items-center gap-1.5 px-1", SHEET_LABEL)}>
      {children}
      {after}
    </div>
  )
}

/** A quiet row: a card is about to be lost, or a mask will not save. */
function Notice({ children, danger, testId }: { children: ReactNode; danger?: boolean; testId?: string }) {
  return (
    <p
      role="status"
      data-testid={testId}
      className={cn(
        "m-0 flex items-start gap-2 rounded-lg px-2.5 py-2 text-[12.5px] leading-[1.4]",
        danger ? "bg-danger-wash text-danger" : "bg-frame text-ink-2",
      )}
    >
      {danger ? null : <AppIcon name="circle-alert" size={15} className="mt-px shrink-0 text-danger" />}
      <span>{children}</span>
    </p>
  )
}

function TextSheet({
  field,
  value,
  onChange,
}: {
  field: CardTypeDto["fields"][number]
  value: string
  onChange: (fieldId: string, value: string) => void
}) {
  const t = useT()
  return (
    <div className={SHEET}>
      <div className="flex h-9 items-center gap-2 px-3.5">
        <span className={SHEET_LABEL}>{field.name}</span>
        <span className="text-[12.5px] text-ink-4">{t("Flashcards", "FieldOptional")}</span>
      </div>
      <textarea
        aria-label={field.name}
        value={value}
        placeholder={field.hint ?? undefined}
        rows={2}
        onChange={(event) => onChange(field.id, event.target.value)}
        className="w-full resize-none bg-transparent px-3.5 pb-3 text-[14px] leading-[1.5] text-ink outline-none placeholder:text-ink-4"
      />
    </div>
  )
}
