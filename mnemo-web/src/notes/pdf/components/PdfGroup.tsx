import type { ReactNode } from "react"

// Sentence case since caps labels compete with the dialog title.
export function PdfGroup({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <section className={className}>
      <h3 className="text-[12.5px] font-medium text-ink-3">{label}</h3>
      <div className="mt-0.5 [&>*+*]:border-t [&>*+*]:border-line-soft">{children}</div>
    </section>
  )
}
