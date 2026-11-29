// The host's aria-label is the label so a screen reader reads it and skips the rendered subtree.

import katex from 'katex';

export const fallbackClass = 'notes-atom-fallback';

export interface RenderMathOptions {
  readonly display?: boolean;
}

const htmlCacheLimit = 1000;
const htmlCache = new Map<string, string>();

// Only successful renders are cached.
function typeset(source: string, display: boolean): string {
  const key = (display ? 'd:' : 'i:') + source;
  const hit = htmlCache.get(key);
  if (hit !== undefined) {
    htmlCache.delete(key);
    htmlCache.set(key, hit);
    return hit;
  }
  const html = katex.renderToString(source, {
    throwOnError: false,
    displayMode: display,
    output: 'html',
  });
  if (htmlCache.size >= htmlCacheLimit) {
    const oldest = htmlCache.keys().next();
    if (!oldest.done) htmlCache.delete(oldest.value);
  }
  htmlCache.set(key, html);
  return html;
}

export function clearMathCache(): void {
  htmlCache.clear();
}

export function renderMath(
  host: HTMLElement,
  source: string,
  label: string,
  options: RenderMathOptions = {},
): void {
  host.setAttribute('role', 'math');
  host.setAttribute('aria-label', label);
  host.classList.remove(fallbackClass);

  try {
    host.innerHTML = typeset(source, options.display === true);
  } catch {
    // Any other throw shows the label as text so one atom does not blank its block.
    host.classList.add(fallbackClass);
    host.textContent = label;
  }
}
