import { type ComponentType, type FunctionComponent, useEffect, useState } from "react"

/**
 * A component whose code loads the first time it is shown. React.lazy keeps its fallback up for at least
 * 300 ms even when the code arrives sooner. This shows the component as soon as it has loaded.
 */
export function lazyView<P extends object>(
  load: () => Promise<ComponentType<P>>,
  Fallback: ComponentType | null = null,
): FunctionComponent<P> {
  let loaded: ComponentType<P> | null = null
  let pending: Promise<ComponentType<P>> | null = null

  // One load serves every copy on screen. A failed one is dropped so the next mount tries again.
  const start = (): Promise<ComponentType<P>> => {
    pending ??= load().then(
      (view) => (loaded = view),
      (error: unknown) => {
        pending = null
        throw error
      },
    )
    return pending
  }

  return function LazyView(props: P) {
    const [View, setView] = useState(() => loaded)
    const [failure, setFailure] = useState<{ error: unknown } | null>(null)

    useEffect(() => {
      if (View) return
      let cancelled = false
      start().then(
        (view) => {
          if (!cancelled) setView(() => view)
        },
        (error: unknown) => {
          if (!cancelled) setFailure({ error })
        },
      )
      return () => {
        cancelled = true
      }
    }, [View])

    // Thrown while rendering so the error boundary around the view shows it.
    if (failure) throw failure.error
    if (View) return <View {...props} />
    return Fallback ? <Fallback /> : null
  }
}
