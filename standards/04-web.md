# mnemo-web (React and TypeScript)

`mnemo-web` is the user interface. It is a React and TypeScript single page app built with
Vite and styled with Tailwind. It reaches the backend through the Host HTTP API.

## Structure

- Keep the data layer free of React. `api.ts` and `store.ts` export functions and state, not
  hooks that assume a component tree.
- Separate a list of items from the thing that renders it. A menu opened from a `...` button
  and from a right click uses one exported item builder.
- Put pure logic (tree building, mapping, command building, tallying) in its own module.
  It imports no React and has tests.
- Import from the file that defines a symbol. Barrel `index.ts` files exist only for the
  editor folders under `src/notes/editor` and for `components/ui/tooltip`, where they mark the
  public surface of the folder. Do not add new ones.

## TypeScript

- `strict` is on. Keep it on.
- Do not add `any`. Use `unknown` and narrow it.
- Do not add an `as` cast or a `!` assertion that nothing checks. Narrow the value or fix the
  type.

## Styling and design tokens

The design tokens are in `src/styles/tokens.css` and reach Tailwind through the `@theme` block
in `src/index.css`.

- Use the tokens, such as `ink`, `ink-2`, `ink-3`, `canvas`, `frame-hover`, `line` and
  `shadow-pop`. Open `tokens.css` for the full set.
- Use an existing token before adding a new one.
- No hex colors and no `rgba()` in component code. The exceptions are the macOS window
  traffic lights and the PDF page preview.
- Do not add a consumer of `legacy-tokens.css`.

## Components and libraries

- Icons come from `AppIcon` in `src/components/icon`. Do not import `lucide-react` anywhere
  else. Keep the real Mnemo SVGs where a surface uses them.
- Popovers, dropdowns and context menus use Radix. Do not write portal, anchoring or flip logic
  by hand.
- Server state goes through React Query. The library key and a single entity's key are separate
  keys. A mutation invalidates both, or an open page shows stale data.
- Update endpoints such as `PUT /api/decks/{id}` replace the whole record. Send unchanged
  fields back or they are cleared.

## Accessibility

- Use a real `<button>` for an action and a real `<a>` for a link. Do not attach click handlers
  to a `div`.
- Every control is reachable and usable from the keyboard, and shows a visible focus state.
- A button that holds only an icon has an `aria-label`, written as a translation key.

## Loading, empty and error states

Every view that loads data renders three states besides the data:

- Loading, with `Skeleton` or a stable placeholder.
- Empty, with `EmptyState` or `ListState`.
- Error, with a message and a retry where one makes sense.

Do not show the empty state while a request is still running or after it failed.

## Internationalization

Every user-facing string is a translation key present in all six shipped languages:
`en`, `de`, `es`, `fr`, `ja`, `nb`.

- Shared strings are in `Mnemo.Infrastructure/Languages/<lang>.json`.
- Module strings are in `Mnemo.Infrastructure/Modules/<Module>/Translations/<lang>.json`.
- `mnemo-web` fetches the bundle through `src/i18n`. It does not bundle its own copies.
- Translate in components with `useT()`.
- Read the target JSON and confirm the namespace before adding a key. The namespace does not
  always match the module name.
- Add keys with a targeted edit against a unique anchor. Do not rewrite a whole translation
  file.
- A string with a count is a set of keys with one base name, `Xxx_one`, `Xxx_few`, `Xxx_many`
  and `Xxx_other`, chosen with `tPlural(t, ns, "Xxx", count)` from `src/i18n/plural.ts` by
  `Intl.PluralRules` for the UI language. A missing form falls back to `Xxx_other`, then to the
  plain key. Every language fills `_other`. English, German, Spanish and Norwegian also fill
  `_one`. Japanese fills only `_other`.
- Older strings are a pair of literal keys, `XxxOne` and `XxxMany`, chosen with `tPlural` or
  `pluralKey` and a `{ one, many }` object. Every language, Japanese included, fills both keys.
  Move a pair to the suffixed form when you change it.
- Every form reads the count from the same placeholder (`{count}`, or `{0}` in older keys). The
  one form uses it too, because some languages use the one form for 21 or for 0.
- Do not write "card(s)" and do not test `count === 1` in a component.
- A Host warning that carries a count is created with `TransferWarning.Plural(key, count)` for
  a suffixed key, or `TransferWarning.Counted(oneKey, manyKey, count)` for an older pair. The
  client picks the form.
- The translation files are embedded in `Mnemo.Infrastructure`. The Host merges each language
  with English the first time that language is requested and caches the result until the Host
  restarts. A missing key falls back to English. Do not rely on that to skip a language. After
  editing a file, rebuild and restart the Host before deciding a key is wrong.

## Known traps

- Emoji literals use the VS16 presentation form. The bare form looks identical and matches
  nothing.
- Old saved content renders through new views. See `01-architecture.md`.
