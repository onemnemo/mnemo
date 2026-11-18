import { BrandLogo } from "@/components/brand/BrandLogo"
import { LOGO_SETTING_KEY, useLogo } from "@/components/brand/useLogo"
import { useT } from "@/i18n/useT"
import { brandMark, LOGO_IDS } from "@/lib/brand/marks"
import { cn } from "@/lib/utils"

import { useSettingsStore } from "../../store"
import { Block } from "../kit"
import { ChoiceCard } from "./ChoiceCard"

export function LogoGalleryRow({
  title,
  description,
  divider,
}: {
  title: string
  description?: string
  divider: boolean
}) {
  const t = useT()
  const selected = useLogo()
  const setValue = useSettingsStore((s) => s.setValue)

  return (
    <div className={cn(divider && "border-b border-line")}>
      <Block label={title} description={description}>
        <div className="grid grid-cols-4 gap-2.5">
          {LOGO_IDS.map((id) => {
            const isSelected = id === selected
            const name = t("Settings", brandMark(id)?.label ?? "LogoAccent")
            return (
              <ChoiceCard key={id} name={name} selected={isSelected} onSelect={() => void setValue(LOGO_SETTING_KEY, id)}>
                <span className="grid h-[58px] place-items-center rounded-[10px] bg-frame">
                  <BrandLogo variant="icon" logo={id} width={30} height={25} />
                </span>
              </ChoiceCard>
            )
          })}
        </div>
      </Block>
    </div>
  )
}
