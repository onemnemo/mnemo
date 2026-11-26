import type { WidgetInstanceDto } from "@/api/types"

import { findWidget } from "../widgets/registry"
import { WidgetBoundary } from "./WidgetBoundary"

/** What sits inside a tile: the widget behind its error boundary. */
export function TileContent({ instance, renderColumns }: { instance: WidgetInstanceDto; renderColumns: number }) {
  const registration = findWidget(instance.widgetId)
  if (registration === undefined) return null
  const Body = registration.component

  return (
    <WidgetBoundary widgetId={instance.widgetId}>
      <Body instance={instance} manifest={registration.manifest} renderColumns={renderColumns} />
    </WidgetBoundary>
  )
}
