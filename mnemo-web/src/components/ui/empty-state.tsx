import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { cn } from "@/lib/utils"

export function EmptyState({
  icon,
  art,
  title,
  description,
  action,
  className,
}: {
  icon?: IconName
  art?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("mx-auto flex max-w-[360px] flex-col items-center gap-3 text-center", className)}>
      {art ? (
        <div className="text-ink-3">{art}</div>
      ) : icon ? (
        <div className="grid size-14 place-items-center rounded-xl bg-frame text-ink-3">
          <AppIcon name={icon} size={22} />
        </div>
      ) : null}
      <h2 className="text-[20px] font-bold tracking-[-0.012em] text-ink">{title}</h2>
      {description ? <p className="text-body-small text-ink-3">{description}</p> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  )
}
