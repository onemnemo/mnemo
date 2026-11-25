import { useId } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useCommandRunner } from "@/components/shell/palette/useCommandRunner"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { openImport } from "@/library/transfer"
import { cn } from "@/lib/utils"

import { CardRow } from "../../parts"

const NS = "WidgetRecent"

export interface StartRowProps {
  /** Tiles carry a title and a hint. Compact rows carry the title alone. */
  variant: "tiles" | "compact"
  columns: number
  /** Sitting on a panel, so the buttons take a sunken tone to show against it. */
  framed?: boolean
}

function StartButton({
  title,
  hint,
  icon,
  variant,
  framed,
  onSelect,
}: {
  title: string
  hint: string
  icon: string
  variant: StartRowProps["variant"]
  framed: boolean
  onSelect: () => void
}) {
  const hintId = useId()
  const tone = framed ? "bg-canvas-sunken hover:bg-frame-active" : "bg-frame hover:bg-frame-hover"

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={onSelect}
        className={cn("flex h-8 min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] font-medium text-ink transition-colors", tone, PRESS, FOCUS)}
        style={{ transitionDuration: "var(--duration-fast)" }}
      >
        <AppIcon name={icon} size={16} strokeWidth={1.7} className="shrink-0 text-ink-2" />
        <span className="truncate">{title}</span>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-describedby={hintId}
      className={cn("flex min-h-0 min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-xl px-4 py-3.5 text-left transition-colors", tone, PRESS, FOCUS)}
      style={{ transitionDuration: "var(--duration-fast)" }}
    >
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-[9px] text-ink-2", framed ? "bg-frame" : "bg-canvas-sunken")}>
        <AppIcon name={icon} size={20} strokeWidth={1.7} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold text-ink">{title}</span>
        <span id={hintId} className="mt-0.5 block truncate text-[12.5px] text-ink-3">
          {hint}
        </span>
      </span>
    </button>
  )
}

/** Four ways to begin, shown in place of the recent items while there are none. */
export function StartRow({ variant, columns, framed = false }: StartRowProps) {
  const t = useT()
  const { run } = useCommandRunner()

  const starts = [
    { title: t(NS, "StartNote"), hint: t(NS, "StartNoteHint"), icon: "file-text", onSelect: () => run("new-page") },
    { title: t("Library", "NewDeck"), hint: t(NS, "StartDeckHint"), icon: "square-stack", onSelect: () => run("new-deck") },
    { title: t(NS, "StartMap"), hint: t(NS, "StartMapHint"), icon: "network", onSelect: () => run("new-map") },
    { title: t("Sidebar", "Import"), hint: t(NS, "StartImportHint"), icon: "download", onSelect: () => openImport("home") },
  ]

  const buttons = starts.map((start) => <StartButton key={start.icon} {...start} variant={variant} framed={framed} />)

  if (variant === "compact") {
    return (
      <div className="grid min-h-0 content-start gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {buttons}
      </div>
    )
  }
  return <CardRow columns={columns}>{buttons}</CardRow>
}
