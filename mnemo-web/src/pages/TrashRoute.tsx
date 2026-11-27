import { ModuleHomePage } from "@/components/module-home/ModuleHomePage"
import { TrashPage } from "@/trash/components/TrashPage"

/** The trash as a page of its own: one list across every module, in the same column as the module homes. */
export function TrashRoute() {
  return (
    <ModuleHomePage className="@container relative">
      <TrashPage />
    </ModuleHomePage>
  )
}
