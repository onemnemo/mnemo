import { AppIcon } from "@/components/icon/AppIcon"

/** The mark in front of a page. The page of a database has one of its own. */
export function NoteMark({ icon, empty, database }: { icon?: string | null; empty?: boolean; database?: boolean }) {
  if (!icon) return <AppIcon name={database ? "notes/database" : empty ? "notes/page-empty" : "notes/page"} size={16} className="text-ink-3" preserveColors={false} />
  return (
    <span aria-hidden data-note-icon className="grid size-4 select-none overflow-hidden place-items-center text-[13px] leading-none">
      {icon}
    </span>
  )
}
