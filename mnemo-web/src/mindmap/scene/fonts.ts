// Widths from the fallback face are wrong so the projector waits for the first load.

export interface FontLoading {
  readonly status: "loading" | "loaded"
  addEventListener(type: "loadingdone", listener: () => void): void
}

export interface FontEpoch {
  readonly current: () => number
  readonly subscribe: (listener: () => void) => () => void
}

export function createFontEpoch(fonts: FontLoading | null): FontEpoch {
  let epoch = fonts === null || fonts.status === "loaded" ? 1 : 0
  const listeners = new Set<() => void>()

  // `loadingdone` also fires for a failed load and widths may have changed.
  fonts?.addEventListener("loadingdone", () => {
    epoch += 1
    for (const listener of listeners) listener()
  })

  return {
    current: () => epoch,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export const fontEpoch: FontEpoch = createFontEpoch(
  typeof document !== "undefined" && "fonts" in document ? document.fonts : null,
)
