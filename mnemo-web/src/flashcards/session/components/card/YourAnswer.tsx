import { cn } from "@/lib/utils"

/** The text a Test card shows in place of the box once revealed. */
export function YourAnswer({ text, blank, className }: { text: string; blank: string; className?: string }) {
  const empty = !text.trim()
  return <div className={cn("sc-yours", empty && "opacity-70", className)}>{empty ? blank : text}</div>
}
