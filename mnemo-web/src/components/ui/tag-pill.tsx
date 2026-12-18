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
      data-grey={hue < 0 || undefined}
      className={cn("tag-pill inline-flex h-5 items-center whitespace-nowrap rounded-[5px] px-1.5 text-[12px] font-medium", className)}
      style={{ ...style, "--tag-hue": hue } as CSSProperties}
    />
  )
}
