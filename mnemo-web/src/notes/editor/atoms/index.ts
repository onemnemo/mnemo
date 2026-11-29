// The views are grafted on here so schema/inlines.ts holds only data conversion.

import type { InlineModule } from '../registry/types';
import { equationView } from './equation-view';
import { fractionView } from './fraction-view';

const viewBySpanKind: Record<InlineModule['spanKind'], InlineModule['realizedView']> = {
  equation: equationView,
  fraction: fractionView,
};

export function withAtomViews(modules: readonly InlineModule[]): readonly InlineModule[] {
  return modules.map((module) => {
    const realizedView = viewBySpanKind[module.spanKind];
    return realizedView ? { ...module, realizedView } : module;
  });
}

export { equationView } from './equation-view';
export { fractionView } from './fraction-view';
export { renderMath, fallbackClass } from './katex';
export { mountEquationEditor } from './equation-editor';
export type {
  ArrowEscape,
  EquationEditorHandle,
  EquationEditorOptions,
} from './equation-editor';
export { insertEquation } from './commands';
export { equationOpenOnInsert, openEditorOnInsert, opensEditorAt } from './open-on-insert';
