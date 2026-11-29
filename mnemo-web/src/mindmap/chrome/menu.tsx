import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { ArrowCap } from "../model/document"
import { Slot } from "./bits"
import { CAPS } from "./choices"
import { FlyoutPanel } from "./FlyoutPanel"
import { EndsGlyph } from "./glyphs"

// The wrapper is relative because the flyout positions against it.
export function Popped({
  label,
  face,
  open,
  onOpen,
  width,
  children,
}: {
  label: string
  face: ReactNode
  open: boolean
  onOpen: (open: boolean) => void
  width?: string
  children: ReactNode
}) {
  return (
    <span className="relative flex">
      <Slot wide label={label} active={open} onClick={() => onOpen(!open)}>
        <span className="flex items-center gap-0.5">
          {face}
          <AppIcon name="chevron-down" size={11} className="opacity-55" />
        </span>
      </Slot>
      {open ? (
        <FlyoutPanel onClose={() => onOpen(false)} className={width}>
          {children}
        </FlyoutPanel>
      ) : null}
    </span>
  )
}

export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="px-1 pb-1.5 last:pb-0.5">
      <h3 className="px-0.5 py-1 text-[11px] font-semibold tracking-[0.04em] text-ink-3 uppercase">
        {label}
      </h3>
      <div className="flex gap-1">{children}</div>
    </section>
  )
}

// Fills its row so rows still line up.
export function Cell({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "grid h-8 flex-1 place-items-center rounded-[9px] outline-none transition-colors duration-(--duration-press) ease-[ease] focus-visible:ring-2 focus-visible:ring-accent",
        active ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
      )}
    >
      {children}
    </button>
  )
}

// The name sits on the row since the two rows differ only by direction.
export function CapRow({
  label,
  end,
  value,
  onPick,
}: {
  label: string
  end: "start" | "end"
  value: ArrowCap
  onPick: (cap: ArrowCap) => void
}) {
  const t = useT()
  return (
    <div className="flex flex-1 items-center gap-1">
      <span className="w-[34px] shrink-0 text-[10.5px] text-ink-3">{label}</span>
      {CAPS.map((cap) => (
        <Cell
          key={cap.value}
          label={`${label} ${t("Mindmap", cap.key)}`}
          active={value === cap.value}
          onClick={() => onPick(cap.value)}
        >
          <EndsGlyph
            start={end === "start" ? cap.value : "none"}
            end={end === "end" ? cap.value : "none"}
          />
        </Cell>
      ))}
    </div>
  )
}
