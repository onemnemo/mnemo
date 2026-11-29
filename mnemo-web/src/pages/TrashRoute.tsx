import { ModuleHomePage } from "@/components/module-home/ModuleHomePage"
import { TrashPage } from "@/trash/components/TrashPage"

export function TrashRoute() {
  return (
    <ModuleHomePage className="@container relative">
      <TrashPage />
    </ModuleHomePage>
  )
}
