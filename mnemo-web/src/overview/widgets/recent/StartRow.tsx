import { useCommandRunner } from "@/components/shell/palette/useCommandRunner"
import { useT } from "@/i18n/useT"
import { openImport } from "@/library/transfer"

import { CardRow } from "../../parts"
import { StartButton } from "./StartButton"

const NS = "WidgetRecent"

export interface StartRowProps {
  /** Tiles carry a title and a hint. Compact rows carry the title alone. */
  variant: "tiles" | "compact"
  columns: number
  /** Sitting on a panel, so the buttons take a sunken tone to show against it. */
  framed?: boolean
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
