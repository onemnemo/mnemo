import { listItemClass } from '../blocks/list-start';

export interface ItemLabel {
  readonly sid: string;
  readonly text: string;
  /** The width of the number column, in characters. */
  readonly chars: number;
}

export interface LabelSheet {
  sync(labels: ReadonlyMap<string, ItemLabel>): void;
  destroy(): void;
}

interface Entry {
  readonly rule: CSSStyleRule;
  text: string;
  chars: number;
}

// Rules are keyed by class since the browser indexes those. Only a changed label writes to the sheet.
export function createLabelSheet(doc: Document, scope: string): LabelSheet {
  const element = doc.createElement('style');
  element.setAttribute('data-list-labels', scope);
  doc.head.appendChild(element);
  const sheet = element.sheet as CSSStyleSheet;
  const entries = new Map<string, Entry>();
  const quoted = (text: string): string => `"${text}."`;

  return {
    sync(labels) {
      for (const [sid, { text, chars }] of labels) {
        const entry = entries.get(sid);
        if (entry === undefined) {
          const at = sheet.insertRule(
            `[data-list-scope="${scope}"] .${listItemClass(sid)}[data-numbered]{--list-label:${quoted(text)};--list-label-chars:${String(chars)}}`,
            sheet.cssRules.length,
          );
          entries.set(sid, { rule: sheet.cssRules[at] as CSSStyleRule, text, chars });
          continue;
        }
        if (entry.text !== text) {
          entry.rule.style.setProperty('--list-label', quoted(text));
          entry.text = text;
        }
        if (entry.chars !== chars) {
          entry.rule.style.setProperty('--list-label-chars', String(chars));
          entry.chars = chars;
        }
      }
      if (entries.size === labels.size) return;
      const gone = new Set<CSSRule>();
      for (const [sid, entry] of entries) {
        if (labels.has(sid)) continue;
        gone.add(entry.rule);
        entries.delete(sid);
      }
      for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
        if (gone.has(sheet.cssRules[i])) sheet.deleteRule(i);
      }
    },
    destroy() {
      element.remove();
    },
  };
}
