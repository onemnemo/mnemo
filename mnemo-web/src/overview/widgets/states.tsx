import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/useT"

// The desktop has no loading or error states. A broken tile would otherwise show zeroes.
export function WidgetLoading({ rows = 3 }: { rows?: number }) {
  const widths = ["w-2/5", "w-3/5", "w-1/3", "w-1/2", "w-2/3"]

  return (
    <div className="flex h-full flex-col gap-2 pt-1">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className={`h-3 ${widths[index % widths.length]}`} />
      ))}
    </div>
  )
}

export function WidgetError({ onRetry }: { onRetry: () => void }) {
  const t = useT()

  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 px-2 text-center">
      <p className="text-body-small text-ink-3">{t("Overview", "WidgetLoadFailed")}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-sm text-caption text-ink underline underline-offset-2"
      >
        {t("Overview", "Retry")}
      </button>
    </div>
  )
}
