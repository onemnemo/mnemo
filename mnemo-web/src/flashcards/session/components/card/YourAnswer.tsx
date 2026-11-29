import { cn } from "@/lib/utils"

export function YourAnswer({ text, blank, className }: { text: string; blank: string; className?: string }) {
  const empty = !text.trim()
  return <div className={cn("sc-yours", empty && "opacity-70", className)}>{empty ? blank : text}</div>
}
