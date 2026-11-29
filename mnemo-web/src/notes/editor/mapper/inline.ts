import { Mark, type Node as PMNode } from 'prosemirror-model';
import type { AnyMarkModule, BlockSchema, InlineModule } from '../registry/types';
import { plainSpan } from '../../model/spans';
import {
  defaultTextStyle,
  type InlineSpan,
  type TextSpan,
  type TextStyle,
} from '../../model/types';

type MutableStyle = Record<string, unknown>;

export interface InlineMapper {
  toInline(
    spans: readonly InlineSpan[],
    schema: BlockSchema,
    options?: { readonly withMarks?: boolean },
  ): PMNode[];
  fromInline(line: PMNode): InlineSpan[];
}

// Mark.addToSet orders marks by schema rank which keeps output stable.
export function createInlineMapper(
  markModules: readonly AnyMarkModule[],
  inlineModules: readonly InlineModule[],
): InlineMapper {
  const marksByName = new Map(markModules.map((m) => [m.markName, m]));
  const inlineByKind = new Map(inlineModules.map((m) => [m.spanKind, m]));
  const inlineByNode = new Map(inlineModules.map((m) => [m.nodeName, m]));

  function marksFor(style: TextStyle, schema: BlockSchema): readonly Mark[] {
    let set = Mark.none;
    for (const module of markModules) {
      const value = style[module.styleKey];
      // A module with toAttrs decides when there is no mark.
      const attrs = module.toAttrs ? module.toAttrs(value) : value === true ? {} : null;
      if (attrs === null) continue;
      const type = schema.marks[module.markName];
      set = type.create(attrs).addToSet(set);
    }
    return set;
  }

  function styleFor(marks: readonly Mark[]): TextStyle {
    const style: MutableStyle = { ...defaultTextStyle };
    for (const mark of marks) {
      const module = marksByName.get(mark.type.name);
      // An unknown mark cannot be written to the wire.
      if (!module) continue;
      style[module.styleKey] = module.fromAttrs
        ? module.fromAttrs(mark.attrs as Record<string, unknown>)
        : true;
    }
    return style as unknown as TextStyle;
  }

  return {
    toInline(spans, schema, options) {
      const withMarks = options?.withMarks ?? true;
      const out: PMNode[] = [];
      for (const span of spans) {
        const marks = withMarks ? marksFor(span.style, schema) : Mark.none;
        if (span.kind === 'text') {
          // Empty text is skipped since PM rejects empty text nodes.
          if (span.text.length === 0) continue;
          out.push(schema.text(span.text, marks));
          continue;
        }
        const module = inlineByKind.get(span.kind);
        if (!module) continue;
        out.push(module.serialize.toNode(span, schema).mark(marks));
      }
      return out;
    },

    fromInline(line) {
      const spans: InlineSpan[] = [];
      line.content.forEach((child) => {
        const style = styleFor(child.marks);
        if (child.isText) {
          const span: TextSpan = { kind: 'text', text: child.text ?? '', style };
          spans.push(span);
          return;
        }
        const module = inlineByNode.get(child.type.name);
        if (!module) return;
        const span = module.serialize.fromNode(child) as InlineSpan;
        spans.push({ ...span, style });
      });
      // The wire format needs one empty, default-styled span per line.
      return spans.length > 0 ? spans : [plainSpan('')];
    },
  };
}
