import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { cn } from "@/lib/utils"

import { EmojiPickerPopover } from "./EmojiPickerPopover"

export function EmojiPickerButton({
  value,
  context,
  onChange,
  fallback,
  label,
  size = 32,
  glyphSize,
  className,
}: {
  value: string | null
  context?: string
  onChange: (char: string | null) => void
  fallback: IconName
  label: string
  /** Box size in px. */
  size?: number
  glyphSize?: number
  className?: string
}) {
  const [open, setOpen] = useState(false)

  const glyph = glyphSize ?? Math.round(size * 0.78)

  return (
    <EmojiPickerPopover
      value={value}
      context={context}
      label={label}
      onChange={onChange}
      open={open}
      onOpenChange={setOpen}
    >
      <button
        type="button"
        title={label}
        aria-label={label}
        className={cn(
          "flex shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-frame-hover",
          open && "bg-frame-hover",
          className,
        )}
        style={{ width: size, height: size, transitionDuration: "var(--duration-fast)" }}
      >
        {value ? (
          <span aria-hidden style={{ fontSize: glyph, lineHeight: 1 }}>
            {value}
          </span>
        ) : (
          <AppIcon name={fallback} size={glyph} strokeWidth={1.5} className="text-ink-icon" />
        )}
      </button>
    </EmojiPickerPopover>
  )
}
