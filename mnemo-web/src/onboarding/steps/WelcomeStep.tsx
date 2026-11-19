import { useState } from "react"

import { BrandLogo } from "@/components/brand/BrandLogo"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"

import { LanguageMenu } from "./LanguageMenu"

/**
 * The opening statement. Every answer in the flow has a sane default, so skipping is not
 * an unfinished job, it is a shorter route to the same place.
 */
export function WelcomeStep({
  leaving,
  onSetUp,
  onSkip,
}: {
  leaving: boolean
  onSetUp: () => void
  onSkip: () => void
}) {
  const t = useT()
  const [portal, setPortal] = useState<HTMLElement | null>(null)

  return (
    <div className="flex flex-col items-center text-center">
      <BrandLogo variant="icon" width={86} height={72} className="mb-11" />

      <h1
        tabIndex={-1}
        className="m-0 mb-2 text-[44px] font-[750] leading-[1.15] tracking-[-0.025em] text-ink outline-none"
      >
        {t("Onboarding", "WelcomeTitle")}
      </h1>
      <p className="m-0 mb-[34px] mt-3.5 max-w-[520px] text-[16px] text-ink-2">
        {t("Onboarding", "WelcomeLead")}
      </p>

      <Button size="lg" className="h-11 rounded-[11px] px-6 text-[15.5px]" disabled={leaving} onClick={onSetUp}>
        {t("Onboarding", "WelcomeSetUp")}
      </Button>

      <span className="absolute bottom-[22px] left-6">
        <LanguageMenu container={portal} disabled={leaving} />
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="absolute bottom-[22px] right-6 text-ink-3"
        disabled={leaving}
        onClick={onSkip}
      >
        {t("Onboarding", "Skip")}
      </Button>
      <div ref={setPortal} />
    </div>
  )
}
