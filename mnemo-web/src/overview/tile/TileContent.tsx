import type { WidgetInstanceDto } from "@/api/types"

import { findWidget } from "../widgets/registry"
import { UnavailableTile } from "./UnavailableTile"
import { WidgetBoundary } from "./WidgetBoundary"

/** What sits inside a tile: the widget, or the placeholder for one that is no longer installed. */
export function TileContent({ instance, renderColumns }: { instance: WidgetInstanceDto; renderColumns: number }) {
  const registration = findWidget(instance.widgetId)
  const Body = registration?.component

  if (Body === undefined || registration === undefined) return <UnavailableTile widgetId={instance.widgetId} />

  return (
    <WidgetBoundary widgetId={instance.widgetId}>
      <Body instance={instance} manifest={registration.manifest} renderColumns={renderColumns} />
    </WidgetBoundary>
  )
}
