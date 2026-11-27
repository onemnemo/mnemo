import { createContext } from "react"

/** The ids of favourite pages, so a page row can offer the right star verb without its own query. */
export const FavouriteIdsContext = createContext<ReadonlySet<string>>(new Set())
