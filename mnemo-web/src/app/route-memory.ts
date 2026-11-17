import { forgetStoredRoute } from "@/app/tabs/storage"
import { canonicalRoute } from "@/app/tabs/route"

/**
 * What a route remembers between visits, and how to make it forget.
 *
 * The tabs are saved and restored on launch, so after a render failure the saved tab would put
 * the user in front of the same throw on their next visit, and the crash would read as "Notes
 * is broken" rather than as one note. The route boundary asks here to forget the crashed
 * route, and the saved tabs keep their module's page in its place. The crash screen's own
 * recovery action clears the saved tabs outright.
 */
export function forgetRouteMemory(_routeKey: string, _error: Error, hash: string): void {
  forgetStoredRoute(canonicalRoute(hash))
}
