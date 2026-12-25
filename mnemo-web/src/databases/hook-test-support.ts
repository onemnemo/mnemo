import { type QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, createElement, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"

export interface HookResult<T> {
  current: T | undefined
}

function Probe<T>({ use, out }: { use: () => T; out: HookResult<T> }) {
  out.current = use()
  return null
}

/** Mounts a hook under StrictMode. The caller unmounts `root`. */
export function mountHook<T>(client: QueryClient, use: () => T): { root: Root; result: HookResult<T> } {
  const result: HookResult<T> = { current: undefined }
  const root = createRoot(document.createElement("div"))
  const probe = createElement(Probe<T>, { use, out: result })
  act(() => root.render(createElement(StrictMode, null, createElement(QueryClientProvider, { client }, probe))))
  return { root, result }
}

export const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

export async function until(check: () => boolean): Promise<void> {
  // Wait by clock time. A zero timeout takes about 15 ms on Windows and 1 ms on Linux.
  const deadline = performance.now() + 5000
  while (performance.now() < deadline) {
    if (check()) return
    await tick()
  }
  throw new Error("The condition never held.")
}
