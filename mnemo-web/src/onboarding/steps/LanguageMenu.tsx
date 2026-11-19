import { useQuery } from "@tanstack/react-query"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu"
import { fetchLanguages } from "@/i18n/api"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

/** The language, applied as it is picked so the screen proves it did something. */
export function LanguageMenu({ container, disabled }: { container: HTMLElement | null; disabled?: boolean }) {
  const t = useT()
  const language = useI18nStore((s) => s.language)
  const setLanguage = useI18nStore((s) => s.setLanguage)
  const { data } = useQuery({ queryKey: ["i18n", "languages"], queryFn: fetchLanguages })

  const choices = data && data.length > 0 ? data : [{ code: language, name: language, nativeName: language }]
  const current = choices.find((choice) => choice.code === language)?.nativeName ?? language

  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant="outline"
          disabled={disabled}
          aria-label={`${t("Onboarding", "LangLabel")} ${current}`}
          icon={<AppIcon name="globe" size={15} />}
          trailing={<AppIcon name="chevron-down" size={14} className="text-ink-3" />}
        >
          {current}
        </Button>
      </MenuTrigger>
      <MenuContent align="start" side="top" container={container} className="w-[220px] text-left">
        <MenuRadioGroup value={language} onValueChange={(next) => void setLanguage(next)}>
          {choices.map((choice) => (
            <MenuRadioItem key={choice.code} value={choice.code}>
              {choice.nativeName}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}
