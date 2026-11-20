import { TrashPage } from "@/trash/components/TrashPage"

/** The trash as a page of its own: one list across every module, in the same column as the module homes. */
export function TrashRoute() {
  return (
    <div className="@container relative mx-auto max-w-[980px] px-8 pb-20 pt-[72px]">
      <TrashPage />
    </div>
  )
}
