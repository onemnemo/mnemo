import type { ReactNode } from "react"

/** The one place rows get their hairlines: between siblings, and none after a subheader. */
export function SettingRowList({ children }: { children: ReactNode }) {
  return (
    <div className="[&>*+*]:border-t [&>*+*]:border-line [&>[data-subheader]+*]:border-t-0">{children}</div>
  )
}
