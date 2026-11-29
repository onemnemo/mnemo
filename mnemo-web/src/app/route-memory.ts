import { forgetStoredRoute } from "@/app/tabs/storage"
import { canonicalRoute } from "@/app/tabs/route"

export function forgetRouteMemory(_routeKey: string, _error: Error, hash: string): void {
  forgetStoredRoute(canonicalRoute(hash))
}
