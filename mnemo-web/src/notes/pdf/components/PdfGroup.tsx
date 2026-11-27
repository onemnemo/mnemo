import type { ReactNode } from "react"

/**
 * A titled run of rows.
 *
 * Sentence case rather than letterspaced uppercase: a caps micro-label shouts its word louder than
 * the dialog title above it, and three of them stacked down a 336px rail is most of what makes a
 * settings column look like a pile.
 */
export function PdfGroup({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <section className={className}>
      <h3 className="text-[12.5px] font-medium text-ink-3">{label}</h3>
      {/* Hairlines between rows, not around the group. The rows are what run together; a box
          around all of them separates the wrong thing. */}
      <div className="mt-0.5 [&>*+*]:border-t [&>*+*]:border-line-soft">{children}</div>
    </section>
  )
}
