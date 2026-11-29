import { createContext } from "react"

// Lets a page row offer the star verb without a query of its own.
export const FavouriteIdsContext = createContext<ReadonlySet<string>>(new Set())
