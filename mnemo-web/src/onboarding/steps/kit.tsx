import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

export function Head({ title, className }: { title: string; className?: string }) {
  return (
    <h1
      tabIndex={-1}
      className={cn(
        "m-0 text-balance text-[30px] font-[750] leading-[1.1] tracking-[-0.03em] text-ink outline-none",
        className,
      )}
    >
      {title}
    </h1>
  )
}

export function StepNav({
  onBack,
  onNext,
  nextLabel,
  forwardFirst = false,
  disabled = false,
  className,
}: {
  onBack: () => void
  onNext: () => void
  nextLabel: string
  forwardFirst?: boolean
  disabled?: boolean
  className?: string
}) {
  const t = useT()
  const back = (
    <Button
      variant="ghost"
      size="lg"
      disabled={disabled}
      icon={<AppIcon name="arrow-left" size={15} />}
      className="gap-1.5 rounded-md px-3 font-medium text-ink-3"
      onClick={onBack}
    >
      {t("Common", "Back")}
    </Button>
  )
  const next = (
    <Button
      variant="solid"
      size="lg"
      disabled={disabled}
      trailing={<AppIcon name="arrow-right" size={16} strokeWidth={1.75} />}
      className="h-10 gap-2 rounded-md pl-[18px] pr-4 text-[14.5px] font-semibold"
      onClick={onNext}
    >
      {nextLabel}
    </Button>
  )
  return (
    <div className={cn("flex items-center gap-2", className)}>
      {forwardFirst ? next : back}
      {forwardFirst ? back : next}
    </div>
  )
}
