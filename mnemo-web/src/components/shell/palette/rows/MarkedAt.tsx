import { segmentsAt } from "@/search/mark"

export function MarkedAt({ text, idx }: { text: string; idx: readonly number[] }) {
  return segmentsAt(text, idx).map((segment, i) =>
    segment.hit ? (
      <b key={i} className="font-semibold text-ink">
        {segment.text}
      </b>
    ) : (
      segment.text
    ),
  )
}
