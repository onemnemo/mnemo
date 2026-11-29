import type { ReactNode } from "react"

import { Skeleton } from "@/components/ui/skeleton"

import { CardRow, Head } from "../parts"
import { STRIP_CARDS } from "./card-strip"
import { WidgetError } from "./states"

interface CardStripProps {
  title: string
  icon: string
  state: "loading" | "error" | "empty" | "ready"
  retry: () => void
  loadingCards?: number
  empty: ReactNode
  framedEmpty?: boolean
  children: ReactNode
}

export function CardStrip({ title, icon, state, retry, loadingCards = STRIP_CARDS, empty, framedEmpty, children }: CardStripProps) {
  const panel = (content: ReactNode) => <div className="flex min-h-0 flex-1 flex-col rounded-xl bg-frame px-4 py-3.5">{content}</div>

  return (
    <div className="flex h-full w-full flex-col">
      <Head title={title} icon={icon} className="ml-1" />
      {state === "loading" ? (
        <CardRow columns={STRIP_CARDS}>
          {Array.from({ length: loadingCards }, (_, index) => (
            <Skeleton key={index} className="rounded-xl" />
          ))}
        </CardRow>
      ) : state === "error" ? (
        panel(<WidgetError onRetry={retry} />)
      ) : state === "empty" ? (
        framedEmpty ? panel(empty) : empty
      ) : (
        <CardRow columns={STRIP_CARDS}>{children}</CardRow>
      )}
    </div>
  )
}
