import { useEffect, useRef } from "react"
import { create } from "zustand"

// Without href or onSelect the segment is the current place.
export interface Crumb {
  label: string
  icon?: string
  href?: string
  // For places that live in page state rather than the route, such as a folder in the map library.
  onSelect?: () => void
  // Extra data attributes, such as a drop target for dragging items into a folder.
  data?: Record<`data-${string}`, string>
  // Only the last crumb can be renamed in place.
  editable?: boolean
}

interface TrailState {
  crumbs: Crumb[] | null
  // A module home has no page bar unless the page inside it asks for one.
  showOnHome: boolean
  setCrumbs: (crumbs: Crumb[] | null, showOnHome?: boolean) => void
}

const useTrailStore = create<TrailState>((set) => ({
  crumbs: null,
  showOnHome: false,
  setCrumbs: (crumbs, showOnHome = false) => set({ crumbs, showOnHome }),
}))

export function useTrail(): Crumb[] | null {
  return useTrailStore((s) => s.crumbs)
}

export function useTrailShowsOnHome(): boolean {
  return useTrailStore((s) => s.showOnHome)
}

export function usePublishTrail(crumbs: Crumb[], { showOnHome = false }: { showOnHome?: boolean } = {}): void {
  // Keyed on the serialised labels so an inline array does not fire the effect on every render.
  const key = JSON.stringify(crumbs)
  const latest = useRef(crumbs)
  latest.current = crumbs

  useEffect(() => {
    useTrailStore.getState().setCrumbs(latest.current, showOnHome)
    return () => useTrailStore.getState().setCrumbs(null)
  }, [key, showOnHome])
}
