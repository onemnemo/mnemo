// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { DOMSerializer, Fragment } from 'prosemirror-model';
import { createEditorSchema } from './index';

describe('mark rendering', () => {
  const { schema } = createEditorSchema();

  it.each(['sub', 'sup'] as const)(
    'renders underline and strike inside %s so their lines follow the script baseline',
    (script) => {
      const scriptSet = schema.marks[script].create().addToSet([]);
      const strikeSet = schema.marks.strike.create().addToSet(scriptSet);
      const marks = schema.marks.underline.create().addToSet(strikeSet);
      const rendered = DOMSerializer.fromSchema(schema).serializeFragment(
        Fragment.from(schema.text('2', marks)),
        { document },
      );
      const host = document.createElement('div');
      host.append(rendered);

      expect(host.querySelector(`${script} > u > s`)?.textContent).toBe('2');
    },
  );

  it.each(['strong', 'em'] as const)('keeps code with %s inside it as one code run', (mark) => {
    const code = schema.marks.codeMark.create();
    const styled = schema.marks[mark].create().addToSet(code.addToSet([]));
    const rendered = DOMSerializer.fromSchema(schema).serializeFragment(
      Fragment.from([schema.text('x', [code]), schema.text('2', styled), schema.text('y', [code])]),
      { document },
    );
    const host = document.createElement('div');
    host.append(rendered);

    expect(host.querySelectorAll('code')).toHaveLength(1);
    expect(host.querySelector('code')?.textContent).toBe('x2y');
  });

  it.each(['sub', 'sup'] as const)('keeps code with %s inside it as one code run', (script) => {
    const code = schema.marks.codeMark.create();
    const scripted = schema.marks[script].create().addToSet(code.addToSet([]));
    const rendered = DOMSerializer.fromSchema(schema).serializeFragment(
      Fragment.from([schema.text('x', [code]), schema.text('2', scripted), schema.text('y', [code])]),
      { document },
    );
    const host = document.createElement('div');
    host.append(rendered);

    expect(host.querySelectorAll('code')).toHaveLength(1);
    expect(host.querySelector(`code > ${script}`)?.textContent).toBe('2');
    expect(host.querySelector('code')?.textContent).toBe('x2y');
  });
});
