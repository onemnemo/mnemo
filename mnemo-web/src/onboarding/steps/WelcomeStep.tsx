import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"

import { Eyes } from "./Eyes"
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
      <Eyes height={40} className="mb-[22px]" />
      <h1
        tabIndex={-1}
        className="m-0 mb-8 text-balance text-[36px] font-[680] leading-[1.1] tracking-[-0.022em] text-ink outline-none"
      >
        {t("Onboarding", "WelcomeTitle")}
      </h1>
      <Button
        variant="solid"
        size="md"
        className="h-9 px-5 text-[13.5px] font-semibold"
        disabled={leaving}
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
