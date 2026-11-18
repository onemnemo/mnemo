// @vitest-environment jsdom

/**
 * The slash menu plugin, driven through a real mounted `EditorView` so the
 * trigger is read out of an actual document and a pick runs the registry's own
 * insert against it. Placement is not asserted here: jsdom measures everything
 * as zero, so that is `floating/position.test.ts`'s job.
 */

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { createDocumentMapper } from '../mapper/document';
import { createEditorSchema } from '../schema';
import { block, span, styled } from '../mapper/fixtures';
import type { Block } from '../../model/types';
import { editorHistory } from '../history';
import { undo } from '../history';
import { slashMenuPlugin } from './slash-menu';

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

/**
 * Stands in for the bundle by splitting a key into words, so `Heading3` reads
 * "Heading 3" the way the shipped string does. Matching runs against the
 * resolved label, so a key jammed into one word would make queries like
 * "heading 3" miss for a reason the shipped app does not have. Rows are still
 * asserted by their key, through `data-row`, so a translation edit cannot
 * break a test about behaviour.
 */
function translate(key: string): string {
  return key.replace(/([a-z])([A-Z0-9])/g, '$1 $2');
}

beforeAll(() => {
  // jsdom does no layout and ships neither of these; PM's mousedown path asks
  // the document what is under the pointer, and the menu scrolls its current
  // row into view. Both are absent rather than broken.
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    // no layout to scroll
  };
});

afterEach(() => {
  document.body.replaceChildren();
});

function mount(blocks: Block[]): EditorView {
  const result = mapper.toDoc(blocks);
  if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const state = EditorState.create({
    doc: result.doc,
    schema,
    plugins: [editorHistory(), slashMenuPlugin(registry, { translate })],
  });
  return new EditorView(container, { state });
}

function menuEl(): HTMLElement {
  const el = document.querySelector('.notes-slash-menu');
  if (!el) throw new Error('menu not in the document');
  return el as HTMLElement;
}

function isOpen(): boolean {
  return !menuEl().hasAttribute('data-hidden');
}

function rows(): HTMLElement[] {
  return [...menuEl().querySelectorAll<HTMLElement>('.notes-slash-menu-row')];
}

function rowLabels(): string[] {
  return rows().map((row) => row.dataset.row ?? '');
}

function selectedLabel(): string | undefined {
  return menuEl().querySelector<HTMLElement>('.notes-slash-menu-row.is-selected')?.dataset.row;
}

/** Types `text` one character at a time, the way the trigger really sees it. */
function type(view: EditorView, text: string): void {
  for (const character of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (handler) =>
      handler(view, from, to, character, () => view.state.tr),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(character, from, to));
  }
}

function press(view: EditorView, key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  return view.someProp('handleKeyDown', (f) => f(view, event)) === true;
}

/** Caret at the first offset inside the first block's line. */
function caretAtStart(view: EditorView): void {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
}

/** Caret at the end of the first block's line. */
function caretAtEnd(view: EditorView): void {
  const line = view.state.doc.child(0).firstChild;
  const end = 2 + (line ? line.content.size : 0);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
}

function firstBlock(view: EditorView): PMNode {
  return view.state.doc.child(0);
}

function lineText(node: PMNode): string {
  const line = node.firstChild;
  return line ? line.textBetween(0, line.content.size) : '';
}

describe('when the menu opens', () => {
  it('stays closed on an ordinary line', () => {
    const view = mount([block('Text', [span('hello')])]);
    caretAtStart(view);
    expect(isOpen()).toBe(false);
  });

  it('opens once the line starts with a slash', () => {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, '/');
    expect(isOpen()).toBe(true);
  });

  it('closes again when the slash is removed', () => {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, '/');
    view.dispatch(view.state.tr.delete(2, 3));
    expect(isOpen()).toBe(false);
  });

  it('stays closed when the slash follows a letter', () => {
    const view = mount([block('Text', [span('and')])]);
    caretAtEnd(view);
    type(view, '/');
    expect(isOpen()).toBe(false);
  });

  it('stays closed when the slash follows punctuation, so a URL stays a URL', () => {
    const view = mount([block('Text', [span('http:')])]);
    caretAtEnd(view);
    type(view, '/');
    expect(isOpen()).toBe(false);
  });

  it('opens after a space anywhere in the line', () => {
    const view = mount([block('Text', [span('some text ')])]);
    caretAtEnd(view);
    type(view, '/');
    expect(isOpen()).toBe(true);
  });

  it('opens after an opening bracket', () => {
    const view = mount([block('Text', [span('note (')])]);
    caretAtEnd(view);
    type(view, '/');
    expect(isOpen()).toBe(true);
  });

  it('stays closed inside a code block, where a slash is ordinary source', () => {
    const view = mount([block('Code', [span('')], { kind: 'code', language: 'text', source: '' })]);
    caretAtStart(view);
    type(view, '/');
    expect(isOpen()).toBe(false);
  });

  it('stays closed while a range is selected', () => {
    const view = mount([block('Text', [span('/x')])]);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 4)));
    expect(isOpen()).toBe(false);
  });

  /**
   * A path, a route or a date starts with a slash and is ordinary content. The
   * menu belongs to the keystroke that typed the slash, not to the shape of the
   * line the caret happens to be in.
   */
  it('stays closed when the caret is put in a line that already starts with a slash', () => {
    const view = mount([block('Text', [span('/etc/hosts is the file')])]);
    caretAtStart(view);
    expect(isOpen()).toBe(false);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 8)));
    expect(isOpen()).toBe(false);
  });

  it('stays closed while such a line goes on being edited', () => {
    const view = mount([block('Text', [span('/etc/hosts')])]);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 12)));
    type(view, ' is the file');
    expect(isOpen()).toBe(false);
  });

  it('closes when the caret leaves the query for another block', () => {
    const view = mount([block('Text', [span('')]), block('Text', [span('after')])]);
    caretAtStart(view);
    type(view, '/quo');
    expect(isOpen()).toBe(true);
    const nextLine = view.state.doc.child(0).nodeSize + 2;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, nextLine)));
    expect(isOpen()).toBe(false);
  });

  it('closes when the caret goes back in front of the slash', () => {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, '/quo');
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    expect(isOpen()).toBe(false);
  });

  /**
   * An inline atom holds a position but no text. A pick replaces only its own
   * token, so an equation earlier in the line is no reason to refuse.
   */
  it('opens when the slash is typed after an inline equation', () => {
    const view = mount([
      block('Text', [span(''), { kind: 'equation', latex: 'x^2', style: styled({}) }, span(' ')]),
    ]);
    caretAtEnd(view);
    type(view, '/');
    expect(isOpen()).toBe(true);
  });

  it('stays closed when the caret is merely placed after a slash beside an equation', () => {
    const view = mount([
      block('Text', [span('/'), { kind: 'equation', latex: 'x^2', style: styled({}) }]),
    ]);
    caretAtStart(view);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    expect(isOpen()).toBe(false);
  });
});

describe('the rows', () => {
  function openMenu(query = ''): EditorView {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, `/${query}`);
    return view;
  }

  it('reads in the desktop order, text blocks then inserts', () => {
    openMenu();
    expect(rowLabels()).toEqual([
      'Text',
      'Heading1',
      'Heading2',
      'Heading3',
      'Heading4',
      'BulletList',
      'NumberedList',
      'Todo',
      'Quote',
      'Callout',
      'CalloutWarning',
      'Code',
      'Divider',
      'TwoColumn',
      'Image',
      'Table',
      'Equation',
      'Symbol',
      'Page',
    ]);
  });

  it('draws an icon in every tile', () => {
    // The tile reads project art only, so a bare lucide name draws an empty square.
    openMenu();
    const bare = rows()
      .filter((row) => row.querySelector('.notes-slash-menu-row-tile svg') === null)
      .map((row) => row.dataset.row);
    expect(bare).toEqual([]);
  });

  it('heads each section with its group label', () => {
    openMenu();
    const groups = [...menuEl().querySelectorAll<HTMLElement>('.notes-slash-menu-group')].map(
      (group) => group.textContent,
    );
    expect(groups).toEqual(['Slash Group Basic', 'Slash Group Insert']);
  });

  it('filters to what the query matches', () => {
    openMenu('quo');
    expect(rowLabels()).toEqual(['Quote']);
  });

  it('goes away when nothing matches, rather than standing over the line empty', () => {
    openMenu('zzz');
    expect(menuEl().hasAttribute('data-hidden')).toBe(true);
  });

  it('draws each row with its name and the shortcut that makes the block', () => {
    openMenu('quo');
    expect(rows()[0].querySelector('.notes-slash-menu-row-name')?.textContent).toBe('Quote');
    expect(rows()[0].querySelector('.notes-slash-menu-row-aside')?.textContent).toBe('>');
  });

  it('leaves the description undrawn by default', () => {
    openMenu('quo');
    expect(rows()[0].querySelector('.notes-slash-menu-row-desc')).toBeNull();
  });

  it('shows no shortcut for a block nothing typed can make', () => {
    openMenu('equation');
    expect(rows()[0].querySelector('.notes-slash-menu-row-aside')).toBeNull();
  });
});

describe('keyboard', () => {
  function openMenu(query = ''): EditorView {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, `/${query}`);
    return view;
  }

  it('starts on the first row', () => {
    openMenu();
    expect(selectedLabel()).toBe('Text');
  });

  it('walks down and back up', () => {
    const view = openMenu();
    press(view, 'ArrowDown');
    press(view, 'ArrowDown');
    expect(selectedLabel()).toBe('Heading2');
    press(view, 'ArrowUp');
    expect(selectedLabel()).toBe('Heading1');
  });

  it('clamps at both ends rather than wrapping', () => {
    const view = openMenu();
    press(view, 'ArrowUp');
    expect(selectedLabel()).toBe('Text');
    for (let i = 0; i < 30; i++) press(view, 'ArrowDown');
    expect(selectedLabel()).toBe('Page');
  });

  it('Home and End reach the ends in one press', () => {
    const view = openMenu();
    press(view, 'End');
    expect(selectedLabel()).toBe('Page');
    press(view, 'Home');
    expect(selectedLabel()).toBe('Text');
  });

  it('goes back to the first row when the query changes', () => {
    const view = openMenu();
    press(view, 'ArrowDown');
    expect(selectedLabel()).toBe('Heading1');
    type(view, 'h');
    expect(selectedLabel()).toBe(rowLabels()[0]);
  });

  it('keeps the chosen row through a transaction that leaves the query alone', () => {
    // A late plugin dispatch, the spell checker's marks among them, must not snap the
    // highlight back, or Enter right after an arrow inserts the top row.
    const view = openMenu();
    press(view, 'ArrowDown');
    press(view, 'ArrowDown');
    view.dispatch(view.state.tr.setMeta('late', true));
    expect(selectedLabel()).toBe('Heading2');
    expect(isOpen()).toBe(true);
  });

  it('Escape closes and leaves the typed text to be edited', () => {
    const view = openMenu('quo');
    expect(press(view, 'Escape')).toBe(true);
    expect(isOpen()).toBe(false);
    expect(lineText(firstBlock(view))).toBe('/quo');
  });

  it('hands every key back when the menu is closed', () => {
    const view = mount([block('Text', [span('hi')])]);
    caretAtStart(view);
    expect(press(view, 'ArrowDown')).toBe(false);
    expect(press(view, 'Enter')).toBe(false);
    expect(press(view, 'Escape')).toBe(false);
  });

  /** There is no way to put the caret in such a line and use those keys if the
   * menu claims them, which is what a line beginning with a path costs. */
  it('hands them back on a line it did not raise', () => {
    const view = mount([block('Text', [span('/usr/local/bin')]), block('Text', [span('next')])]);
    caretAtStart(view);
    expect(press(view, 'ArrowDown')).toBe(false);
    expect(press(view, 'ArrowUp')).toBe(false);
    expect(press(view, 'Home')).toBe(false);
    expect(press(view, 'End')).toBe(false);
    expect(press(view, 'Enter')).toBe(false);
  });

  it('stays dismissed after Escape while the query goes on being typed', () => {
    const view = openMenu('quo');
    press(view, 'Escape');
    type(view, 'te');
    expect(isOpen()).toBe(false);
    expect(press(view, 'Enter')).toBe(false);
    expect(firstBlock(view).type.name).toBe('paragraph');
    expect(lineText(firstBlock(view))).toBe('/quote');
  });

  /** A dismissal is of one trigger, not of the block it was typed in. */
  it('a slash typed afresh raises it again after a dismissal', () => {
    const view = openMenu('quo');
    press(view, 'Escape');
    view.dispatch(view.state.tr.delete(2, 6));
    type(view, '/');
    expect(isOpen()).toBe(true);
  });

  it('hands Enter and the caret keys back once the query matches nothing', () => {
    // A path, a date or a route: the line stopped being a command, so the keys
    // it was borrowing belong to the editor again and Enter splits the block.
    const view = openMenu('usr');
    expect(isOpen()).toBe(false);
    expect(press(view, 'Enter')).toBe(false);
    expect(press(view, 'ArrowDown')).toBe(false);
    expect(press(view, 'Home')).toBe(false);
  });
});

describe('picking a row', () => {
  function openMenu(query: string, blocks?: Block[]): EditorView {
    const view = mount(blocks ?? [block('Text', [span('')])]);
    caretAtStart(view);
    type(view, `/${query}`);
    return view;
  }

  it('converts the block and takes the typed query with it', () => {
    const view = openMenu('quo');
    press(view, 'Enter');
    expect(firstBlock(view).type.name).toBe('quote');
    expect(lineText(firstBlock(view))).toBe('');
  });

  it('closes on the way', () => {
    const view = openMenu('quo');
    press(view, 'Enter');
    expect(isOpen()).toBe(false);
  });

  it('leaves the caret in the converted block', () => {
    const view = openMenu('quo');
    press(view, 'Enter');
    expect(view.state.selection.empty).toBe(true);
    expect(view.state.selection.$from.parent.type.name).toBe('line');
  });

  it('reaches the heading level the row names, not just the heading type', () => {
    const view = openMenu('heading 3');
    press(view, 'Enter');
    expect(firstBlock(view).type.name).toBe('heading');
    expect(firstBlock(view).attrs.level).toBe(3);
  });

  /**
   * A sid is the name the AI has already been given and quotes back. A
   * conversion is the same block changing shape, so it has to keep it.
   */
  it('keeps the block identity across the conversion', () => {
    const original = block('Text', [span('')], { kind: 'empty' }, { sid: 'abc12', order: 7 });
    const view = openMenu('quo', [original]);
    press(view, 'Enter');
    const converted = firstBlock(view);
    expect(converted.attrs.sid).toBe('abc12');
    expect(converted.attrs.id).toBe(original.id);
    expect(converted.attrs.order).toBe(7);
  });

  it('is one undo step, taking the type back and leaving the query', () => {
    const view = openMenu('quo');
    press(view, 'Enter');
    undo(view.state, view.dispatch);
    expect(firstBlock(view).type.name).toBe('paragraph');
    expect(lineText(firstBlock(view))).toBe('/quo');
  });

  it('a mouse press on a row picks that row, not the highlighted one', () => {
    const view = openMenu('');
    const quote = rows().find((row) => row.dataset.row === 'Quote');
    quote?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(firstBlock(view).type.name).toBe('quote');
  });
});

/**
 * The query typed after a sentence is a command about that sentence's block.
 * A pick replaces exactly the token, so the sentence stays where it was.
 */
describe('picking a row from a query typed mid-line', () => {
  function openMidLine(query: string, text = 'some text '): EditorView {
    const view = mount([block('Text', [span(text)])]);
    caretAtEnd(view);
    type(view, `/${query}`);
    expect(isOpen()).toBe(true);
    return view;
  }

  it('converts the block around the text and takes only the token', () => {
    const view = openMidLine('quo');
    press(view, 'Enter');
    expect(firstBlock(view).type.name).toBe('quote');
    expect(lineText(firstBlock(view))).toBe('some text ');
  });

  it('leaves the caret where the token was', () => {
    const view = openMidLine('heading 2');
    press(view, 'Enter');
    expect(view.state.selection.empty).toBe(true);
    expect(view.state.selection.from).toBe(2 + 'some text '.length);
  });

  it('keeps an equation earlier in the line', () => {
    const view = mount([
      block('Text', [span(''), { kind: 'equation', latex: 'x^2', style: styled({}) }, span(' ')]),
    ]);
    caretAtEnd(view);
    type(view, '/quo');
    press(view, 'Enter');
    expect(firstBlock(view).type.name).toBe('quote');
    expect(firstBlock(view).firstChild?.firstChild?.type.name).toBe('equationSpan');
  });

  it('puts a block with nowhere to type after the text rather than over it', () => {
    const view = openMidLine('divider');
    press(view, 'Enter');
    expect(firstBlock(view).type.name).toBe('paragraph');
    expect(lineText(firstBlock(view))).toBe('some text ');
    expect(view.state.doc.child(1).type.name).toBe('divider');
    // And a place to carry on typing below it, as an empty-line pick gets.
    expect(view.state.doc.child(2).type.name).toBe('paragraph');
    expect(view.state.selection.$from.node(view.state.selection.$from.depth - 1).type.name).toBe(
      'paragraph',
    );
  });

  it('does the same for a table', () => {
    const view = openMidLine('table');
    press(view, 'Enter');
    expect(firstBlock(view).type.name).toBe('paragraph');
    expect(lineText(firstBlock(view))).toBe('some text ');
    expect(view.state.doc.child(1).type.name).toBe('table');
    expect(view.state.selection.$from.node(view.state.selection.$from.depth - 1).type.name).toBe(
      'tableCell',
    );
  });

  it('is one undo step, giving the token back in place', () => {
    const view = openMidLine('quo');
    press(view, 'Enter');
    undo(view.state, view.dispatch);
    expect(firstBlock(view).type.name).toBe('paragraph');
    expect(lineText(firstBlock(view))).toBe('some text /quo');
  });
});

/**
 * The rows whose block draws itself from its payload and has no line to type
 * in. Picking one has to leave the caret somewhere real, because the position
 * inside such a block's line renders no DOM at all.
 */
describe('picking a row for a block with nowhere to type', () => {
  function pick(label: string, blocks?: Block[]): EditorView {
    const view = mount(blocks ?? [block('Text', [span('')])]);
    caretAtStart(view);
    type(view, `/${label}`);
    press(view, 'Enter');
    return view;
  }

  function blockAt(view: EditorView, index: number): PMNode {
    return view.state.doc.child(index);
  }

  it('converts the block the caret was in', () => {
    const view = pick('equation');
    expect(firstBlock(view).type.name).toBe('equationBlock');
    expect(firstBlock(view).attrs.latex).toBe('');
  });

  it('keeps the block identity, the same as every other row', () => {
    const original = block('Text', [span('')], { kind: 'empty' }, { sid: 'abc12', order: 7 });
    const view = pick('equation', [original]);
    expect(firstBlock(view).attrs.sid).toBe('abc12');
    expect(firstBlock(view).attrs.order).toBe(7);
  });

  it('puts a block below to carry on typing in', () => {
    const view = pick('equation');
    expect(view.state.doc.childCount).toBe(2);
    expect(blockAt(view, 1).type.name).toBe('paragraph');
  });

  it('leaves the caret in that block rather than in the converted one', () => {
    const view = pick('equation');
    const { $from } = view.state.selection;
    expect($from.node($from.depth - 1).type.name).toBe('paragraph');
  });

  it('uses the block already below instead of adding a second one', () => {
    const view = pick('equation', [block('Text', [span('')]), block('Text', [span('after')])]);
    expect(view.state.doc.childCount).toBe(2);
    expect(lineText(blockAt(view, 1))).toBe('after');
  });

  it('still adds one when the block below cannot hold a caret either', () => {
    const view = pick('equation', [block('Text', [span('')]), block('Divider', [span('')])]);
    expect(view.state.doc.childCount).toBe(3);
    expect(blockAt(view, 1).type.name).toBe('paragraph');
    expect(blockAt(view, 2).type.name).toBe('divider');
  });

  it('does the same for the divider row, which has the same problem', () => {
    const view = pick('divider');
    expect(firstBlock(view).type.name).toBe('divider');
    expect(blockAt(view, 1).type.name).toBe('paragraph');
  });

  it('is one undo step, taking the new block back with the conversion', () => {
    const view = pick('equation');
    undo(view.state, view.dispatch);
    expect(view.state.doc.childCount).toBe(1);
    expect(firstBlock(view).type.name).toBe('paragraph');
    expect(lineText(firstBlock(view))).toBe('/equation');
  });
});

/**
 * DOM focus never leaves the editor while the menu is up, which is what lets
 * the query go on being typed. That makes the editor the only element a screen
 * reader is watching, so it is the editor that has to point at the list and at
 * the row the arrows are on.
 */
describe('what the menu tells a screen reader', () => {
  function openMenu(query = ''): EditorView {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, `/${query}`);
    return view;
  }

  function listEl(): HTMLElement {
    const el = menuEl().querySelector('.notes-slash-menu-list');
    if (!el) throw new Error('list not in the document');
    return el as HTMLElement;
  }

  function activeRow(view: EditorView): HTMLElement | null {
    const id = view.dom.getAttribute('aria-activedescendant');
    return id ? document.getElementById(id) : null;
  }

  it('the list names itself', () => {
    openMenu();
    expect(listEl().getAttribute('role')).toBe('listbox');
    // The fixture's translate splits a key into words, as the real bundle does.
    expect(listEl().getAttribute('aria-label')).toBe('Slash Menu Label');
  });

  it('the editor points at the open list', () => {
    const view = openMenu();
    expect(view.dom.getAttribute('aria-expanded')).toBe('true');
    expect(view.dom.getAttribute('aria-controls')).toBe(listEl().id);
  });

  it('the active descendant is the highlighted row, and follows the arrows', () => {
    const view = openMenu();
    expect(activeRow(view)?.dataset.row).toBe('Text');
    press(view, 'ArrowDown');
    expect(activeRow(view)?.dataset.row).toBe('Heading1');
    press(view, 'End');
    expect(activeRow(view)?.dataset.row).toBe('Page');
  });

  it('follows a filter down to the row it leaves standing', () => {
    const view = openMenu('quo');
    expect(activeRow(view)?.dataset.row).toBe('Quote');
  });

  /** Announcing an open list with nothing in it is worse than announcing none. */
  it('says nothing is open when the query matches none', () => {
    const view = openMenu('zzz');
    expect(view.dom.hasAttribute('aria-activedescendant')).toBe(false);
    expect(view.dom.hasAttribute('aria-expanded')).toBe(false);
  });

  it('lets go of all of it when the menu closes', () => {
    const view = openMenu('quo');
    press(view, 'Escape');
    expect(view.dom.hasAttribute('aria-expanded')).toBe(false);
    expect(view.dom.hasAttribute('aria-controls')).toBe(false);
    expect(view.dom.hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('lets go of it after a pick too', () => {
    const view = openMenu('quo');
    press(view, 'Enter');
    expect(view.dom.hasAttribute('aria-expanded')).toBe(false);
    expect(view.dom.hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('every row has its own id, so the pointer is never ambiguous', () => {
    openMenu();
    const ids = rows().map((row) => row.id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('teardown', () => {
  it('destroy takes the menu out of the document', () => {
    const view = mount([block('Text', [span('')])]);
    view.destroy();
    expect(document.querySelector('.notes-slash-menu')).toBeNull();
  });

  /** The editor outlives its menu on a remount; it must not be left pointing
   * at a list that is no longer in the document. */
  it('destroy leaves nothing pointing at the menu', () => {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, '/');
    const { dom } = view;
    view.destroy();
    expect(dom.hasAttribute('aria-controls')).toBe(false);
    expect(dom.hasAttribute('aria-activedescendant')).toBe(false);
  });
});

describe('dismissal from outside the document', () => {
  function openMenu(): EditorView {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, '/');
    return view;
  }

  /**
   * A press on the note tree, a tab or the topbar dispatches no transaction, so
   * nothing about it reaches a plugin that only watches the document. Without a
   * listener of its own the palette sat over the app until the user came back
   * and pressed Escape.
   */
  it('closes on a press anywhere outside the editor and the menu', () => {
    const view = openMenu();
    expect(isOpen()).toBe(true);

    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(isOpen()).toBe(false);

    // Recorded in the document, not merely hidden: the slash is still at the
    // start of the line, so a menu closed any other way would come straight
    // back on the next transaction.
    type(view, 'h');
    expect(isOpen()).toBe(false);
  });

  it('stays open for a press inside the editor', () => {
    const view = openMenu();
    view.dom.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(isOpen()).toBe(true);
  });

  it('stays open for a press on one of its own rows', () => {
    openMenu();
    rows()[0].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(isOpen()).toBe(true);
  });
});

describe('following the note as it scrolls', () => {
  /**
   * jsdom lays nothing out, so the scroller is described rather than built: an
   * ancestor reporting an overflow and more content than box is what the
   * container lookup wants, and its rect is what decides whether the caret is
   * still in the note. The caret itself measures at the origin.
   */
  function mountInScroller(rect: { top: number; bottom: number; left: number; right: number }): void {
    const result = mapper.toDoc([block('Text', [span('')])]);
    if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);

    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    Object.defineProperty(scroller, 'scrollHeight', { value: 2000 });
    Object.defineProperty(scroller, 'clientHeight', { value: 400 });
    scroller.getBoundingClientRect = () =>
      ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }) as DOMRect;
    document.body.appendChild(scroller);

    const container = document.createElement('div');
    scroller.appendChild(container);
    const view = new EditorView(container, {
      state: EditorState.create({
        doc: result.doc,
        schema,
        plugins: [editorHistory(), slashMenuPlugin(registry, { translate })],
      }),
    });
    caretAtStart(view);
    type(view, '/');
  }

  it('stays open while the line it belongs to is still in the note', () => {
    mountInScroller({ top: -50, bottom: 50, left: -50, right: 50 });
    window.dispatchEvent(new Event('scroll'));
    expect(isOpen()).toBe(true);
  });

  it('closes once that line has scrolled out of the note', () => {
    mountInScroller({ top: 400, bottom: 900, left: 0, right: 600 });
    window.dispatchEvent(new Event('scroll'));
    expect(isOpen()).toBe(false);
  });

  it('answers a resize the same way', () => {
    mountInScroller({ top: 400, bottom: 900, left: 0, right: 600 });
    window.dispatchEvent(new Event('resize'));
    expect(isOpen()).toBe(false);
  });
});

describe('the pointer and the highlight', () => {
  /**
   * Hover used to paint a second row with the same background the keyboard's
   * row has, so two rows read as chosen and Enter took the one the pointer was
   * not over.
   */
  it('moving onto a row makes it the chosen one', () => {
    const view = mount([block('Text', [span('')])]);
    caretAtStart(view);
    type(view, '/');
    expect(selectedLabel()).toBe('Text');

    rows()[2].dispatchEvent(new MouseEvent('mouseenter'));
    expect(selectedLabel()).toBe('Heading2');
    expect(menuEl().querySelectorAll('.is-selected')).toHaveLength(1);

    // And Enter takes the row the pointer moved the highlight to.
    press(view, 'Enter');
    expect(firstBlock(view).type.name).toBe('heading');
    expect(firstBlock(view).attrs.level).toBe(2);
  });
});
