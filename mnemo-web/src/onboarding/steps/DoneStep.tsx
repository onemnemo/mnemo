import { BrandLogo } from "@/components/brand/BrandLogo"
import { useT } from "@/i18n/useT"

import { StepNav } from "./kit"

export function DoneStep({ leaving, onBack, onStart }: { leaving: boolean; onBack: () => void; onStart: () => void }) {
  const t = useT()

  return (
    <div className="flex flex-col items-center text-center">
      <BrandLogo variant="icon" width={52} height={40} className="mb-[26px]" />
      <h1
        tabIndex={-1}
        className="m-0 text-balance text-[40px] font-[750] leading-[1.1] tracking-[-0.03em] text-ink outline-none"
      >
        {t("Onboarding", "DoneTitle")}
      </h1>
      <StepNav
        className="mt-9"
        last
        disabled={leaving}
        nextLabel={t("Onboarding", "DoneStart")}
        onBack={onBack}
        onNext={onStart}
      />
    </div>
  )
}
