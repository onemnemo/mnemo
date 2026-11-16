import { AppIcon } from "@/components/icon/AppIcon"

/** A note's own icon at 16px, or the generic page mark when it has none. */
export function NoteMark({ icon }: { icon?: string | null }) {
  if (!icon) return <AppIcon name="common/file-text" size={16} className="text-ink-3" preserveColors={false} />
  return (
    <span aria-hidden data-note-icon className="grid size-4 select-none overflow-hidden place-items-center text-[13px] leading-none">
      {icon}
    </span>
  )
}
