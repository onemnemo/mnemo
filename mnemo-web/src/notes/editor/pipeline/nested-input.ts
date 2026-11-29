import { Plugin } from 'prosemirror-state';

export function isNestedTextInput(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

const defer = (_view: unknown, event: Event): boolean => isNestedTextInput(event.target);

// Nested inputs skip editor bindings and the browser still delivers the keystroke.
// Include it first so it is asked before the other plugins.
export function nestedInputGuard(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown: defer,
        keypress: defer,
        beforeinput: defer,
        paste: defer,
        cut: defer,
        copy: defer,
      },
    },
  });
}
