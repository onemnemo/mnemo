import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

import { RowLabel } from "./RowLabel"
import { SettingRowList } from "./SettingRowList"

export function SettingsPageShell({
  title,
  description,
  children,
}: {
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

export function SectionTitle({ level = 2, className, children }: { level?: 2 | 3; className?: string; children: ReactNode }) {
  const Heading = level === 2 ? "h2" : "h3"
  return <Heading className={cn("border-b border-line pb-2 text-[13px] font-medium text-ink-3", className)}>{children}</Heading>
}

export function Section({
  title,
  note,
  level,
  className,
  children,
}: {
  title?: string
  note?: string
  level?: 2 | 3
  className?: string
  children: ReactNode
}) {
  return (
    <section className={cn("mt-[26px]", className)}>
      {title && <SectionTitle level={level}>{title}</SectionTitle>}
      {note && <p className="mt-2 text-[13px] text-ink-3">{note}</p>}
      <SettingRowList>{children}</SettingRowList>
    </section>
  )
}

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
      <RowLabel title={label} description={description} />
      <div className="mt-3">{children}</div>
    </div>
  )
}
