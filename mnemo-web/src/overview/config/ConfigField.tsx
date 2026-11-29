import { useDecksQuery } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { SelectControl } from "@/settings/components/controls/SelectControl"
import { StepSliderControl } from "@/settings/components/controls/StepSliderControl"
import { Switch } from "@/components/ui/switch"

import type { WidgetManifest, WidgetSettingSchema } from "../widgets/manifest"
import type { FieldValue } from "./fields"

interface ConfigFieldProps {
  manifest: WidgetManifest
  schema: WidgetSettingSchema
  value: FieldValue
  onChange: (next: FieldValue) => void
}

function useChoices(manifest: WidgetManifest, schema: WidgetSettingSchema) {
  const t = useT()
  const decks = useDecksQuery()

  if (schema.optionSource === "decks") {
    return (decks.data ?? []).map((deck) => ({ value: deck.id, label: deck.name }))
  }
  return (schema.options ?? []).map((option) => ({ value: option.value, label: t(manifest.ns, option.labelKey) }))
}

export function ConfigField({ manifest, schema, value, onChange }: ConfigFieldProps) {
  const t = useT()
  const label = t(manifest.ns, schema.labelKey)
  const choices = useChoices(manifest, schema)

  if (value.type === "range") {
    return (
      <div className="py-3.5">
        <div className="flex items-center justify-between gap-6">
          <p className="text-[13.5px] text-ink">{label}</p>
          <span className="shrink-0 text-[13px] font-medium tabular-nums text-ink-2">
            {Math.round(value.value)}
            {schema.suffix ?? ""}
          </span>
        </div>
        <div className="mt-3">
          <StepSliderControl
            mode="numeric"
            min={schema.minimum ?? 0}
            max={schema.maximum ?? schema.minimum ?? 0}
            step={schema.step ?? 1}
            value={value.value}
            onChange={(next) => onChange({ type: "range", value: next })}
            label={label}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="py-3.5">
      <div className="flex items-center justify-between gap-6">
        <p className="min-w-0 text-[13.5px] text-ink">{label}</p>
        {value.type === "toggle" ? (
          <Switch
            checked={value.value}
            onChange={(next) => onChange({ type: "toggle", value: next })}
            label={label}
          />
        ) : (
          <SelectControl
            value={value.value}
            choices={choices}
            onChange={(next) => onChange({ type: "choice", value: next })}
            label={label}
            placeholder={t("WidgetConfig", "ChoosePlaceholder")}
            className="min-w-[150px] max-w-[200px]"
          />
        )}
      </div>
    </div>
  )
}
