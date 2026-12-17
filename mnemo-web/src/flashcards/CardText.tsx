import { Fragment, useMemo, type ReactNode } from "react"
import katex from "katex"
import "katex/dist/katex.min.css"

import { useT } from "@/i18n/useT"

import { parseCardText, type CardInline } from "./card-format"
import { CLOZE_MASK } from "./study"

function render(tex: string, display: boolean): { html: string } | { error: true } {
  try {
    return {
      html: katex.renderToString(tex, {
        displayMode: display,
        throwOnError: true,
        strict: false,
        // KaTeX's default rule thickness sets inline formulas too large.
        minRuleThickness: 0.06,
      }),
    }
  } catch {
    return { error: true }
  }
}

function Formula({ value, display }: { value: string; display: boolean }) {
  const t = useT()
  const out = useMemo(() => render(value, display), [value, display])

  if ("error" in out) {
    return (
      <span
        title={t("Flashcards", "StudyMathUnreadable")}
        className="rounded-sm bg-danger-wash px-1 font-mono text-[0.85em] text-danger"
      >
        {display ? `$$${value}$$` : `$${value}$`}
      </span>
    )
  }

  return (
    <span
      role="math"
      aria-label={value}
      // KaTeX escapes its input. No HTML passes through.
      className={display ? "my-2 block overflow-x-auto" : "inline-block"}
      dangerouslySetInnerHTML={{ __html: out.html }}
    />
  )
}

function renderInline(nodes: CardInline[], blank?: ReactNode): ReactNode[] {
  return nodes.map((node, i) => {
    // A plain string. An element per run would add line break points under pre-wrap.
    if (node.kind === "text") return blank === undefined ? node.value : withBlanks(node.value, blank)
    if (node.kind === "math") return <Formula key={i} value={node.value} display={node.display} />
    if (node.kind === "ruby") {
      return (
        <ruby key={i}>
          {node.base}
          <rp>(</rp>
          <rt>{node.reading}</rt>
          <rp>)</rp>
        </ruby>
      )
    }

    const children = renderInline(node.children, blank)
    switch (node.mark) {
      case "bold":
        return <strong key={i}>{children}</strong>
      case "italic":
        return <em key={i}>{children}</em>
      case "underline":
        return <u key={i}>{children}</u>
      case "code":
        return <code key={i}>{children}</code>
      case "highlight":
        return <mark key={i}>{children}</mark>
    }
  })
}

function withBlanks(value: string, blank: ReactNode): ReactNode {
  const parts = value.split(CLOZE_MASK)
  if (parts.length === 1) return value
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 ? blank : null}
      {part}
    </Fragment>
  ))
}

export function CardText({ children, blank: given, blanks = false }: { children: string; blank?: ReactNode; blanks?: boolean }) {
  const t = useT()
  const blank = given ?? (blanks ? <span role="img" aria-label={t("Flashcards", "StudyClozeBlank")} className="cloze-blank" /> : undefined)
  const blocks = useMemo(() => parseCardText(children ?? ""), [children])

  return (
    <>
      {blocks.map((block, i) =>
        block.kind === "list" ? (
          <ul key={i}>
            {block.items.map((item, k) => (
              <li key={k}>{renderInline(item, blank)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{renderInline(block.content, blank)}</p>
        ),
      )}
    </>
  )
}
