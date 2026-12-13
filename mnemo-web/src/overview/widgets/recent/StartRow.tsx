import { useCommandRunner } from "@/components/shell/palette/useCommandRunner"
import { useT } from "@/i18n/useT"
import { openImport } from "@/library/transfer"

import { CardRow } from "../../parts"
import { StartButton } from "./StartButton"

const NS = "WidgetRecent"

export interface StartRowProps {
  variant: "tiles" | "compact"
  columns: number
  framed?: boolean
}

export function StartRow({ variant, columns, framed = false }: StartRowProps) {
  const t = useT()
  const { run } = useCommandRunner()

  const starts = [
    { title: t(NS, "StartNote"), icon: "notes/page", onSelect: () => run("new-page") },
    { title: t("Library", "NewDeck"), icon: "square-stack", onSelect: () => run("new-deck") },
    { title: t(NS, "StartMap"), icon: "network", onSelect: () => run("new-map") },
    { title: t("Sidebar", "Import"), icon: "download", onSelect: () => openImport("home") },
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
