import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { RowLabel } from "./RowLabel"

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
  dimmed?: boolean
  align?: "center" | "start"
}) {
  return (
    <div
      className={cn(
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
