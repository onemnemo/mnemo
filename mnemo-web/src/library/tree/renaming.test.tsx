// @vitest-environment jsdom

import { act, useState } from "react"
import { createRoot } from "react-dom/client"
import { expect, it } from "vitest"

import { RenamingContext, usePinWhileEditing } from "./renaming"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Field({ treeKey }: { treeKey: string }) {
  usePinWhileEditing(treeKey, true)
  return null
}

function Harness({ showA }: { showA: boolean }) {
  const [pinned, setPinned] = useState<string | null>(null)
  return (
    <RenamingContext.Provider value={setPinned}>
      {showA && <Field treeKey="a" />}
      <Field treeKey="b" />
      <output>{pinned}</output>
    </RenamingContext.Provider>
  )
}

it("does not clear another row's pin when a row stops editing", () => {
  const host = document.createElement("div")
  const root = createRoot(host)
  act(() => root.render(<Harness showA />))
  expect(host.querySelector("output")!.textContent).toBe("b")
  act(() => root.render(<Harness showA={false} />))
  expect(host.querySelector("output")!.textContent).toBe("b")
  act(() => root.unmount())
})
