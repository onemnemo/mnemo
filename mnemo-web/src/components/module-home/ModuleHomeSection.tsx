import type { HTMLAttributes, ReactNode } from "react"

import { cn } from "@/lib/utils"

/** A label or toolbar with its content, 14px apart. */
export function ModuleHomeSection({
  children,
  className,
  ...props
}: { children: ReactNode; className?: string } & Omit<
  HTMLAttributes<HTMLElement>,
  "children" | "className"
>) {
  return (
    <section className={cn("flex flex-col gap-3.5", className)} {...props}>
      {children}
    </section>
  )
}
