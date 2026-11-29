import { useEffect } from "react"
import { create } from "zustand"

// Without href the segment is the current place.
export interface Crumb {
  label: string
  icon?: string
  href?: string
  // Only the last crumb can be renamed in place.
  editable?: boolean
}

interface TrailState {
  crumbs: Crumb[] | null
  setCrumbs: (crumbs: Crumb[] | null) => void
}

const useTrailStore = create<TrailState>((set) => ({
  crumbs: null,
  setCrumbs: (crumbs) => set({ crumbs }),
}))

export function useTrail(): Crumb[] | null {
  return useTrailStore((s) => s.crumbs)
}

export function usePublishTrail(crumbs: Crumb[]): void {
  // Serialised so an inline array does not fire the effect on every render.
  const key = JSON.stringify(crumbs)

  useEffect(() => {
    useTrailStore.getState().setCrumbs(JSON.parse(key) as Crumb[])
    return () => useTrailStore.getState().setCrumbs(null)
  }, [key])
}
