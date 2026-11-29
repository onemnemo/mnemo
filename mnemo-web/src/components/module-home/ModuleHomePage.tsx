import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export function ModuleHomePage({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-[980px] flex-col gap-10 px-8 pb-20 pt-[72px]",
        className,
      )}
    >
      {children}
    </div>
  )
}
