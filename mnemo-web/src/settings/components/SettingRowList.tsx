import type { ReactNode } from "react"

export function SettingRowList({ children }: { children: ReactNode }) {
  return (
    <div className="[&>*+*]:border-t [&>*+*]:border-line [&>[data-subheader]+*]:border-t-0">{children}</div>
  )
}
