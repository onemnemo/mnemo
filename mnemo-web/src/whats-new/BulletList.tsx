import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** A list of short points, each behind a small dot. */
export function BulletList({
  items,
  className,
}: {
  items: readonly { key: string; content: ReactNode }[]
  className?: string
}) {
  return (
    <ul className={cn("flex flex-col", className)}>
      {items.map((item) => (
        <li key={item.key} className="flex items-baseline gap-2.5 text-[14px] leading-5 text-ink-2">
          <span aria-hidden className="mt-[7px] size-1 flex-none rounded-full bg-ink-4" />
          {item.content}
        </li>
      ))}
    </ul>
  )
}
