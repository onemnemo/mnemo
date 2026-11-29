import type { ComponentPropsWithoutRef, CSSProperties } from "react"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

export function TagPill({
  hue,
  asChild,
  className,
  style,
  ...rest
}: ComponentPropsWithoutRef<"span"> & { hue: number; asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"
  return (
    <Comp
      {...rest}
      className={cn("tag-pill inline-flex items-center rounded-full px-2 py-0.5 text-[12px] font-medium", className)}
      style={{ ...style, "--tag-hue": hue } as CSSProperties}
    />
  )
}
