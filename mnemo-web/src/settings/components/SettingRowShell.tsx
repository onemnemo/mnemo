import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { RowLabel } from "./RowLabel"

/**
 * The settings row anatomy: title and optional description on the left, exactly one
 * control on the right. The list that holds the rows draws the hairlines.
 *
 * The measure is what makes this readable, and it lives on the page rather than here:
 * a row that runs to the window edge strands a control several hundred pixels from
 * its own label, and a label and control pair has to read as one object.
 */
export function SettingRowShell({
  title,
  description,
  children,
  dimmed = false,
  align = "center",
}: {
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** Rows that are visible but not currently actionable. */
  dimmed?: boolean
  /** `start` for controls taller than a line: swatch grids, key lists. */
  align?: "center" | "start"
}) {
  return (
    <div
      className={cn(
        // Wraps rather than squeezing: the controls are fixed-width, so in a narrow
        // window the label column would otherwise shrink until every word breaks.
        "flex flex-wrap justify-between gap-x-8 gap-y-2.5 py-[13px]",
        align === "center" ? "items-center" : "items-start",
        dimmed && "opacity-60",
      )}
    >
      <div className="min-w-[15rem] flex-1">
        <RowLabel title={title} description={description} />
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  )
}
