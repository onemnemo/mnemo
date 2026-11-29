import { memo, type CSSProperties } from "react"

import { useT } from "@/i18n/useT"

import { CardText } from "../CardText"

export const OcclusionAnswer = memo(function OcclusionAnswer({ label, back }: { label: string; back: string }) {
  const t = useT()
  const text = label.trim()

  return (
    <div data-selectable>
      <p
        className="sc-answer m-0"
        style={{ "--fw": 600, color: text ? undefined : "var(--ink-3)" } as CSSProperties}
      >
        {text || t("Flashcards", "OcclusionNoLabel")}
      </p>
      {back.trim() && (
        <div className="chat-prose sc-answer mt-[0.5em] whitespace-pre-wrap" style={{ color: "var(--ink-2)" }}>
          {back.split(/\n{2,}/).map((para, i) => (
            <CardText key={i}>{para}</CardText>
          ))}
        </div>
      )}
    </div>
  )
})
