import { useI18nStore } from "@/i18n/store"
import { useLanguagesQuery } from "@/i18n/useLanguagesQuery"

import { SettingRowShell } from "../SettingRowShell"
import { SelectControl } from "../controls/SelectControl"

export function LanguageRow({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  const language = useI18nStore((s) => s.language)
  const setLanguage = useI18nStore((s) => s.setLanguage)
  const { data } = useLanguagesQuery()

  const choices = (data ?? []).map((l) => ({ value: l.code, label: l.nativeName }))

  return (
    <SettingRowShell title={title} description={description}>
      <SelectControl
        size="row"
        variant="ghost"
        value={language}
        choices={choices.length > 0 ? choices : [{ value: language, label: language }]}
        onChange={(next) => void setLanguage(next)}
        label={title}
      />
    </SettingRowShell>
  )
}
