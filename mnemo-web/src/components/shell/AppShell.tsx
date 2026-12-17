import { useMemo } from "react"

import { isTransientRoute } from "@/app/tabs/route"
import { forgetRouteMemory } from "@/app/route-memory"
import { useHashRoute } from "@/app/router"
import { resolveRoute } from "@/app/routes"
import { RouteErrorBoundary } from "@/components/error/RouteErrorBoundary"
import { ResizeEdges } from "@/components/shell/chrome/ResizeEdges"
import { EdgeStrip } from "@/components/shell/sidebar/EdgeStrip"
import { useEdgeReveal } from "@/components/shell/sidebar/useEdgeReveal"
import { Sidebar } from "@/components/shell/sidebar/Sidebar"
import { ToastHost } from "@/components/shell/ToastHost"
import { TitleBar } from "@/components/shell/titlebar/TitleBar"
import { isModuleHome } from "@/components/module-home/is-module-home"
import { PageBar } from "@/components/shell/pagebar/PageBar"
import { PAGE_BAR_HEIGHT } from "@/components/shell/pagebar/page-bar-height"
import { cn } from "@/lib/utils"
import { useT } from "@/i18n/useT"
import { activeNavRoute, navItemForRoute, useNavCategories } from "@/nav/store"
import { navIcon } from "@/nav/icons"
import { useTrail, useTrailShowsOnHome, type Crumb } from "@/nav/trail"
import { PEEK_BAR_INSET } from "@/peek/bar-inset"
import { SidePeek } from "@/peek/SidePeek"
import { useSettingValue } from "@/settings/store"
import { useShellStore } from "@/stores/shell"

// Modules own only the canvas and the breadcrumb trail.
export function AppShell() {
  const hash = useHashRoute()
  const t = useT()
  const categories = useNavCategories()
  const published = useTrail()
  const showOnHome = useTrailShowsOnHome()
  const collapsed = useShellStore((s) => s.sidebarCollapsed)
  const edgeEnabled = useSettingValue("Appearance.EdgeReveal", true)
  const edge = useEdgeReveal({ enabled: edgeEnabled, collapsed })

  // Memoised on the hash so a shell re-render lets React skip the page.
  const resolved = useMemo(() => resolveRoute(hash), [hash])
  const hasBar = !isTransientRoute(resolved.key) && (showOnHome || !isModuleHome(resolved.key, resolved.params))
  const activeRoute = activeNavRoute(categories, resolved.key)
  const activeItem = navItemForRoute(categories, activeRoute)

  // A note, deck or map publishes its own trail once its page loads, so show nothing until then.
  const awaitsTrail = isModuleHome(resolved.key, []) && resolved.params.length > 0
  const crumbs: Crumb[] =
    published ??
    (awaitsTrail
      ? []
      : activeItem
        ? [{ label: t(activeItem.namespace, activeItem.labelKey), icon: navIcon(activeItem) }]
        : activeRoute === "trash"
          ? [{ label: t("Sidebar", "Trash"), icon: "trash-2" }]
          : [{ label: activeRoute }])

  return (
    <div className="relative flex h-screen overflow-hidden bg-canvas">
      {edge.active ? <EdgeStrip stripProps={edge.stripProps} /> : null}
      <Sidebar
        activeRoute={activeRoute}
        collapsed={collapsed}
        onToggle={useShellStore.getState().toggleSidebar}
        floating={edge.active}
        shown={edge.shown}
        sheetProps={edge.active ? edge.sheetProps : undefined}
        sheetRef={edge.sheetRef}
      />

      <div className={cn("flex min-w-0 flex-1 flex-col", !edge.active && "border-l border-line-soft")}>
        <TitleBar collapsed={collapsed} onExpand={() => useShellStore.getState().setSidebarCollapsed(false)} />

        {/* Sets no z-index. Its layer must be ranked against menus and the palette. */}
        <div className="relative flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {hasBar ? (
              <div className="shrink-0" style={{ marginRight: `var(${PEEK_BAR_INSET}, 0px)` }}>
                <PageBar crumbs={crumbs} />
              </div>
            ) : null}
            <div className="relative min-h-0 min-w-0 flex-1">
              <main className="h-full overflow-y-auto">
                <RouteErrorBoundary hash={hash} routeKey={resolved.key} onCatch={forgetRouteMemory}>
                  {resolved.element}
                </RouteErrorBoundary>
              </main>
              {/* Scoped to the canvas so toasts stay off the chrome. */}
              <ToastHost />
            </div>
          </div>
          <SidePeek barInset={hasBar ? PAGE_BAR_HEIGHT : 0} />
        </div>
      </div>

      <ResizeEdges revealProps={edge.active ? edge.stripProps : undefined} />
    </div>
  )
}
