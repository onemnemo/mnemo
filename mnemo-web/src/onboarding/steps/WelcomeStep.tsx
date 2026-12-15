import { BrandLogo } from "@/components/brand/BrandLogo"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"

import { FORWARD } from "./kit"
import { LanguageMenu } from "./LanguageMenu"

export function WelcomeStep({
  leaving,
  menuContainer,
  onSetUp,
  onSkip,
}: {
  leaving: boolean
  menuContainer: HTMLElement | null
  onSetUp: () => void
  onSkip: () => void
}) {
  const t = useT()

  return (
    <div className="flex flex-col items-center text-center">
      <BrandLogo variant="icon" width={92} height={71} className="mb-[34px]" />
      <h1
        tabIndex={-1}
        className="m-0 mb-9 text-balance text-[48px] font-[750] leading-[1.1] tracking-[-0.03em] text-ink outline-none"
      >
        {t("Onboarding", "WelcomeTitle")}
      </h1>
      <Button
        variant="outline"
        size="lg"
        className={FORWARD}
        disabled={leaving}
        trailing={<AppIcon name="arrow-right" size={16} strokeWidth={1.75} />}
        onClick={onSetUp}
      >
        {t("Onboarding", "GetStarted")}
      </Button>
      <span className="absolute bottom-4 left-4">
        <LanguageMenu container={menuContainer} disabled={leaving} />
      </span>
      <Button
        variant="ghost"
        size="md"
        className="absolute bottom-4 right-4 px-2.5 text-[13.5px] font-medium text-ink-3"
        disabled={leaving}
        onClick={onSkip}
      >
        {t("Onboarding", "Skip")}
      </Button>
    </div>
  )
}
