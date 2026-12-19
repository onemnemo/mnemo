import type { ReactNode } from "react"

export function PdfRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-11 items-center justify-between gap-4 text-[13.5px] text-ink">
      <span className="min-w-0 truncate">{label}</span>
      <div className="shrink-0">{children}</div>
    </div>
  )
}
