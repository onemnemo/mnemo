import { AppIcon } from "@/components/icon/AppIcon"

export function NoteMark({ icon, empty }: { icon?: string | null; empty?: boolean }) {
  if (!icon) return <AppIcon name={empty ? "notes/page-empty" : "notes/page"} size={16} className="text-ink-3" preserveColors={false} />
  return (
    <span aria-hidden data-note-icon className="grid size-4 select-none overflow-hidden place-items-center text-[13px] leading-none">
      {icon}
    </span>
  )
}
