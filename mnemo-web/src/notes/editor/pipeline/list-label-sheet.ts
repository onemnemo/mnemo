import { listItemClass } from '../blocks/list-start';

export interface ItemLabel {
  readonly sid: string;
  readonly text: string;
  /** The width of the number column, in characters. */
  readonly chars: number;
}

export interface LabelSheet {
  has(sid: string): boolean;
  sids(): Set<string>;
  write(items: Iterable<ItemLabel>): void;
  drop(sids: ReadonlySet<string>): void;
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
  // The rules in sheet order, since reading them back from the sheet is slow.
  const rules: string[] = [];
  const quoted = (text: string): string => `"${text}."`;

  return {
    has: (sid) => entries.has(sid),
    sids: () => new Set(entries.keys()),
    write(items) {
      for (const { sid, text, chars } of items) {
        const entry = entries.get(sid);
        if (entry === undefined) {
          const at = sheet.insertRule(
            `[data-list-scope="${scope}"] .${listItemClass(sid)}[data-numbered]{--list-label:${quoted(text)};--list-label-chars:${String(chars)}}`,
            rules.length,
          );
          rules.push(sid);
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
    },
    drop(sids) {
      if (sids.size === 0) return;
      let left = sids.size;
      for (let i = rules.length - 1; i >= 0 && left > 0; i--) {
        if (!sids.has(rules[i])) continue;
        sheet.deleteRule(i);
        entries.delete(rules[i]);
        rules.splice(i, 1);
        left--;
      }
    },
    destroy() {
      element.remove();
    },
  };
}
