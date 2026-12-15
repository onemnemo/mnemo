import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { ORDER, type OnboardingStep } from "../steps"

export function Head({ title, className }: { title: string; className?: string }) {
  return (
    <h1
      tabIndex={-1}
      className={cn(
        "m-0 text-balance text-center text-[32px] font-[750] leading-[1.1] tracking-[-0.03em] text-ink outline-none",
        className,
      )}
    >
      {title}
    </h1>
  )
}

export function Dots({ step }: { step: OnboardingStep }) {
  const t = useT()
  const at = ORDER.indexOf(step)
  return (
    <div
      role="progressbar"
      aria-label={t("Onboarding", "Progress")}
      aria-valuemin={1}
      aria-valuemax={ORDER.length}
      aria-valuenow={at + 1}
      className="flex h-1.5 flex-none items-center gap-1.5"
    >
      {ORDER.map((each, index) => (
        <i
          key={each}
          className={cn(
            "h-1.5 rounded-[3px] transition-[width,background-color] duration-[var(--duration-panel)] ease-[var(--ease-out)]",
            index === at ? "w-5 bg-ink" : "w-1.5 bg-ink-4",
          )}
        />
      ))}
    </div>
  )
}

// The forward button carries the step's weight, so it is outlined until the last step.
export const FORWARD =
  "h-10 gap-2 rounded-[10px] pl-[18px] pr-4 text-[14.5px] font-semibold shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_55%,transparent)]"

export function StepNav({
  onBack,
  onNext,
  nextLabel,
  last = false,
  disabled = false,
  className,
}: {
  onBack: () => void
  onNext: () => void
  nextLabel: string
  last?: boolean
  disabled?: boolean
  className?: string
}) {
  const t = useT()
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Button
        variant="ghost"
        size="lg"
        disabled={disabled}
        icon={<AppIcon name="arrow-left" size={15} />}
        className="gap-1.5 rounded-[10px] px-3 font-medium text-ink-3"
        onClick={onBack}
      >
        {t("Common", "Back")}
      </Button>
      <Button
        variant={last ? "solid" : "outline"}
        size="lg"
        disabled={disabled}
        trailing={<AppIcon name="arrow-right" size={16} strokeWidth={1.75} />}
        className={cn(FORWARD, last && "shadow-none")}
        onClick={onNext}
      >
        {nextLabel}
      </Button>
    </div>
  )
}
