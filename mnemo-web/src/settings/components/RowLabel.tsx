import type { ReactNode } from "react"

/** A setting's title with its description under it. */
export function RowLabel({ title, description }: { title: ReactNode; description?: ReactNode }) {
  return (
    <>
      <div className="text-[14px] font-[550] text-ink">{title}</div>
      {description ? <div className="mt-0.5 text-[13px] leading-snug text-ink-3">{description}</div> : null}
    </>
  )
}
