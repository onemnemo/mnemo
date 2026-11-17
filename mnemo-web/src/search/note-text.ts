import { parseBlocks } from "@/notes/model/wire"
import { isTextSpan, type Block } from "@/notes/model/types"

export const PREVIEW_LINES = 14

function lineOf(block: Block): string {
  return block.spans
    .filter(isTextSpan)
    .map((span) => span.text)
    .join("")
    .trim()
}

function collect(blocks: readonly Block[], out: string[]): void {
  for (const block of blocks) {
    if (out.length >= PREVIEW_LINES) return
    const line = lineOf(block)
    if (line) out.push(line)
    if (block.children) collect(block.children, out)
  }
}

export function noteLines(blocks: unknown): string[] {
  const out: string[] = []
  collect(parseBlocks(blocks), out)
  return out
}
