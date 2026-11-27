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
import { useTrail, type Crumb } from "@/nav/trail"
import { PEEK_BAR_INSET } from "@/peek/bar-inset"
import { SidePeek } from "@/peek/SidePeek"
import { useSettingValue } from "@/settings/store"
import { useShellStore } from "@/stores/shell"

/**
 * The application frame: sidebar, title bar with the tabs, and the canvas.
 *
 * The sidebar and the canvas sit flush with a hairline between them. Modules own the
 * canvas and the breadcrumb trail; they touch nothing else in here.
 */
export function AppShell() {
  const hash = useHashRoute()
  const t = useT()
  const categories = useNavCategories()
  const published = useTrail()
  const collapsed = useShellStore((s) => s.sidebarCollapsed)
  const edgeEnabled = useSettingValue("Appearance.EdgeReveal", true)
  const edge = useEdgeReveal({ enabled: edgeEnabled, collapsed })

  // The page element is rebuilt only when the location changes, so a shell re-render lets React skip the page.
  const resolved = useMemo(() => resolveRoute(hash), [hash])
  const hasBar = !isTransientRoute(resolved.key) && !isModuleHome(resolved.key, resolved.params)
  const activeRoute = activeNavRoute(categories, resolved.key)
  const activeItem = navItemForRoute(categories, activeRoute)

  // Until a module publishes its own trail, the module's name is the whole of it.
  const crumbs: Crumb[] =
    published ??
    (activeItem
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

        {/* The side peek is a sibling of the page column, so it runs under the tab strip. No z-index here: the peek's tier must compare against menus and the palette. */}
        <div className="relative flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Study and test sessions have bars of their own, and the module homes draw a header. */}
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
              {/* Scoped to the canvas rather than the window, so a toast can only cover a module's own content. */}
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
