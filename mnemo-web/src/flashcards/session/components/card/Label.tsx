import { cn } from "@/lib/utils"

export function Label({ children, className }: { children: string; className?: string }) {
  return <div className={cn("sc-label", className)}>{children}</div>
}
