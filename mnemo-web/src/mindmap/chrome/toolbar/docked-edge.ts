import { createContext, useContext } from "react"

import type { DockEdge } from "./placement"

export const DockedEdgeContext = createContext<DockEdge>("bottom")

export const useDockedEdge = (): DockEdge => useContext(DockedEdgeContext)
