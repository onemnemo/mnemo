import { useMemo, useState, type KeyboardEvent } from "react"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { FOCUS } from "@/components/ui/interaction"
import { Modal } from "@/components/ui/modal"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { WidgetPreview } from "../library/WidgetPreview"
import { sizeLabel } from "../tile/size-label"
import { sameSize, widgetName, type WidgetManifest } from "../widgets/manifest"
import { ConfigField } from "./ConfigField"
import { decodeAll, encodeAll, type FieldValue } from "./fields"
import { SizeGlyph } from "./SizeGlyph"

interface WidgetConfigOverlayProps {
  instance: WidgetInstanceDto
  manifest: WidgetManifest
  /** Writes the encoded bag back onto the instance. The store merges it into the draft. */
  onApply: (values: Record<string, string>) => void
  /** Called on Save with a size other than the current one. */
  onResize: (size: WidgetSizeDto) => void
  onRemove: () => void
  onClose: () => void
}

/**
 * Per-tile settings: the tile above, then its size, then its own options.
 *
 * The preview is the point. "Days ahead: 8" means nothing until you watch the chart get denser as
 * you drag it, and a settings dialog that makes you press Save and then go and look is a settings
 * dialog you have to open twice. Size previews the same way.
 *
 * It edits a decoded copy, not the persisted row, and only Save writes it back. Cancel drops the
 * copy and applies nothing. In edit mode the writes land in the board's draft like every other
 * change, so the board is not saved until Done. Remove sits apart on the left.
 */
export function WidgetConfigOverlay({ instance, manifest, onApply, onResize, onRemove, onClose }: WidgetConfigOverlayProps) {
  const t = useT()
  // Read off the manifest once. `settings ?? []` is a fresh array every render, which would make
  // the memo below a memo in name only.
  const schemas = useMemo(() => manifest.settings ?? [], [manifest])

  const [fields, setFields] = useState<Record<string, FieldValue>>(() => decodeAll(schemas, instance.settings))
  const [size, setSize] = useState<WidgetSizeDto>(instance.size)

  // What the preview above the fields is rendered with, so it moves as the controls do rather than
  // showing the tile as it was when the dialog opened.
  const draft = useMemo(() => encodeAll(schemas, fields), [schemas, fields])

  const title = widgetName(t, manifest)
  const sizes = manifest.supportedSizes

  // The radio pattern: one tab stop, and the arrows move the choice and select it.
  function onSizeKey(event: KeyboardEvent<HTMLElement>, position: number) {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const next = (position + step + sizes.length) % sizes.length
    setSize(sizes[next])
    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }

  function save() {
    if (schemas.length > 0) onApply(draft)
    if (!sameSize(size, instance.size)) onResize(size)
    onClose()
  }

  return (
    <Modal
      open
      bare
      onClose={onClose}
      title={title}
      closeLabel={t("WidgetLibrary", "Close")}
      size="md"
      maxHeight="min(720px, calc(100vh - 48px))"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-3 py-3 pl-[22px] pr-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-frame-hover text-ink-2">
            <AppIcon name={manifest.icon} size={17} strokeWidth={1.6} />
          </span>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          <IconButton icon="x" label={t("WidgetLibrary", "Close")} onClick={onClose} />
        </header>

        <WidgetPreview
          manifest={manifest}
          size={size}
          settings={draft}
          boxWidth={452}
          boxHeight={180}
          className="h-[212px] shrink-0 border-y border-line bg-frame-active"
        />

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-[22px] pb-4 pt-1.5">
          {sizes.length > 1 && (
            <div className="pb-2">
              <div className="mb-2 mt-4 text-[12.5px] font-medium text-ink-3">{t("WidgetConfig", "Size")}</div>
              <div role="radiogroup" aria-label={t("WidgetConfig", "Size")} className="grid grid-cols-4 gap-2">
                {sizes.map((candidate, position) => {
                  const label = sizeLabel(candidate)
                  const checked = sameSize(candidate, size)
                  return (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked || (position === 0 && !sizes.some((s) => sameSize(s, size))) ? 0 : -1}
                      onKeyDown={(event) => onSizeKey(event, position)}
                      // Takes the dialog's first focus, so the close button does not.
                      autoFocus={sameSize(candidate, instance.size)}
                      onClick={() => setSize(candidate)}
                      className={cn(
                        "group/size flex flex-col items-center gap-1.5 rounded-[10px] px-1.5 pb-1.5 pt-2 text-[12px] font-medium tabular-nums text-ink-2",
                        "shadow-[inset_0_0_0_1px_var(--line)] transition-[background-color,box-shadow,color] hover:bg-frame-hover",
                        "aria-checked:text-ink aria-checked:shadow-[inset_0_0_0_1.5px_var(--ink)]",
                        FOCUS,
                        "duration-[var(--duration-fast)]",
                      )}
                    >
                      <SizeGlyph size={candidate} />
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {schemas.length > 0 && (
            <div className="[&>*+*]:border-t [&>*+*]:border-line-soft">
              {schemas.map((schema) => {
                const value = fields[schema.key]
                if (value === undefined) return null
                return (
                  <ConfigField
                    key={schema.key}
                    manifest={manifest}
                    schema={schema}
                    value={value}
                    onChange={(next) => setFields((current) => ({ ...current, [schema.key]: next }))}
                  />
                )
              })}
            </div>
          )}
        </div>

        <footer className="flex shrink-0 items-center gap-2 border-t border-line px-[22px] py-3">
          <Button
            variant="ghost"
            icon={<AppIcon name="minus" size={15} strokeWidth={2} />}
            onClick={() => {
              onRemove()
              onClose()
            }}
          >
            {t("WidgetConfig", "Remove")}
          </Button>
          <span className="flex-1" />
          <Button variant="outline" onClick={onClose}>
            {t("WidgetConfig", "Cancel")}
          </Button>
          <Button onClick={save}>{t("WidgetConfig", "Save")}</Button>
        </footer>
      </div>
    </Modal>
  )
}
