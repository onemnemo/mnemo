import { segmentsOf } from "@/search/mark"

// Weight, not colour: a wash behind every match turns the list into a colour field.
export function Marked({ text, tokens, mark }: { text: string; tokens: readonly string[]; mark?: boolean }) {
  return segmentsOf(text, tokens).map((segment, i) =>
    segment.hit ? (
      mark ? (
        <mark key={i} className="rounded-[3px] bg-tone-amber-wash px-px text-ink">
          {segment.text}
        </mark>
      ) : (
        <b key={i} className="font-semibold text-ink">
          {segment.text}
        </b>
      )
    ) : (
      segment.text
    ),
  )
}
