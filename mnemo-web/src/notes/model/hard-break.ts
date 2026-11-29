// A backslash before the line ending stops line-based readers taking it for the next block.
export const HARD_BREAK = '\\\n';

export function endsWithBreakMarker(line: string): boolean {
  let run = 0;
  for (let i = line.length - 1; i >= 0 && line[i] === '\\'; i--) run += 1;
  return run % 2 === 1;
}

export function hardBreaksToTags(markdown: string): string {
  return markdown.replaceAll(HARD_BREAK, '<br>');
}

// A parser reads them as literal backslashes and the reader turns them back into newlines after parsing.
export function splitTrailingBreaks(text: string): { text: string; breaks: number } {
  let breaks = 0;
  while (text.endsWith('\n') && endsWithBreakMarker(text.slice(0, -1))) {
    text = text.slice(0, -HARD_BREAK.length);
    breaks += 1;
  }
  return { text, breaks };
}
