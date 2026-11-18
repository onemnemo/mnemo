import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

/** A pane's heading. The dialog owns the scroll and the column, so this is only the title and its line. */
export function SettingsPageShell({
  title,
  description,
  children,
}: {
  /** Omitted by a page the settings chrome already titles, so the heading is not printed twice. */
  title?: string
  description?: string
  children: ReactNode
}) {
  return (
    <>
      {title || description ? (
        <header className="mb-5">
          {title && <h2 className="text-[24px] font-bold tracking-[-0.015em] text-ink">{title}</h2>}
          {description && <p className="mt-0.5 text-ink-2">{description}</p>}
        </header>
      ) : null}
      {children}
    </>
  )
}

/** A module page's head: its icon tile, name and line. */
export function ModuleHead({ icon, title, description }: { icon: string; title: string; description?: string }) {
  return (
    <header className="mb-[22px] flex items-start gap-4">
      <span data-module-icon className="grid size-14 flex-none place-items-center rounded-[14px] text-ink shadow-[inset_0_0_0_1px_var(--line)]">
        <AppIcon name={icon} size={28} strokeWidth={1.5} />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <h2 className="text-[24px] font-bold tracking-[-0.015em] text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-ink-2">{description}</p>}
      </div>
    </header>
  )
}

/**
 * Sentence case, not letterspaced uppercase. An all-caps micro-label shouts a
 * word like "APPLICATION" louder than the page title it sits under.
 */
export function Section({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  return (
    <section className="mt-[26px]">
      {title && <h2 className="border-b border-line pb-2 text-[13px] font-medium text-ink-3">{title}</h2>}
      {note && <p className="mt-2 text-[13px] text-ink-3">{note}</p>}
      <div className="[&>*+*]:border-t [&>*+*]:border-line">{children}</div>
    </section>
  )
}

/** Label and description on the left, exactly one control on the right. */
export function Row({
  label,
  description,
  children,
  align = "center",
}: {
  label: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** `start` for controls taller than a line: swatch grids, key lists. */
  align?: "center" | "start"
}) {
  return (
    <div className={cn("flex justify-between gap-8 py-[13px]", align === "center" ? "items-center" : "items-start")}>
      <div className="min-w-0">
        <p className="text-[14px] font-[550] text-ink">{label}</p>
        {description && <p className="mt-0.5 text-[13px] leading-snug text-ink-3">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}

/** A stacked block, for controls that need the full measure to themselves. */
export function Block({
  label,
  description,
  children,
}: {
  label: ReactNode
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="py-[13px]">
      <p className="text-[14px] font-[550] text-ink">{label}</p>
      {description && <p className="mt-0.5 text-[13px] leading-snug text-ink-3">{description}</p>}
      <div className="mt-3">{children}</div>
    </div>
  )
}
