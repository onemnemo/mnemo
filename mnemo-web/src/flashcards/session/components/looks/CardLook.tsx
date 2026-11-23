import { useCardLook } from "../../card-look"
import { PageCard } from "./PageCard"
import { SlabCard } from "./SlabCard"
import type { LookCardProps } from "./look-state"

/** The study card in whichever look is chosen. Review, Cram and Test all draw through it. */
export function CardLook(props: LookCardProps) {
  const look = useCardLook()
  switch (look) {
    case "slab":
      return <SlabCard {...props} />
    case "page":
      return <PageCard {...props} />
  }
}
