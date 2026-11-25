# Naming and folder structure

One set of conventions covers the whole project. A reader who knows one module can predict the
shape of the next.

## Where things go

```
Mnemo.Core/            Models, Services (interfaces), Enums, Identity, and a few shared folders
Mnemo.Infrastructure/  Common, Dictionaries, History, Languages, Modules, Services
Mnemo.Host/            the loopback HTTP API (endpoints per feature) and the desktop shell
mnemo-web/src/         one folder per feature, plus components, lib, styles and i18n
standards/             this document set
```

A `mnemo-web` feature folder typically follows this shape:

```
src/<feature>/
  api.ts                 the HTTP layer for this feature, no React
  store.ts               client state, no React components
  <domain>/              pure logic modules, no React
  components/            presentation, one component per file
  <name>.test.ts         tests next to the code they cover
```

Not every feature needs every part. Add a part when the feature needs it, using these names.

## Rules

- Keep namespaces focused and shallow, typically no deeper than four levels.
- One class or interface per file unless there is a strong reason. One React component per file.
- Prefer a new file over a growing one. About 400 lines is the point to check whether the file
  still has one job. A cohesive file may stay longer. Do not split it into tiny files or add
  re-export files to get under the number.
- Use the same feature word in every layer. `flashcards` in the web tree is `Flashcards` in the
  module tree, `FlashcardStore` in Infrastructure and `flashcards` as a commit scope.

## Naming table

| Kind | Convention | Example |
|---|---|---|
| C# class, method, property, public member | PascalCase | `LocalizationService`, `LoadDataAsync` |
| C# interface | `I` prefix | `IFlashcardStudyService`, `IStatisticsManager` |
| C# async method | `Async` suffix | `LoadDataAsync` |
| C# private field | `_camelCase` | `_logger` |
| C# service, endpoints, handler | `<Feature>Service.cs`, `<Feature>Endpoints.cs`, `<Feature>Handler.cs` | `SettingsEndpoints.cs` |
| React component file | `PascalCase.tsx`, one component per file | `DeckRow.tsx` |
| Logic or data module (TS) | `kebab-case.ts`, or one lowercase word | `block-commands.ts`, `store.ts`, `api.ts` |
| Hook | `use<Thing>` in `use<Thing>.ts` | `useDailyActivity.ts` |
| TypeScript type or interface | PascalCase, no `I` prefix | `NoteSummaryDto` |
| Test | `<name>.test.ts` or `.test.tsx` next to the code | `columns.test.ts` |
| Web imports | the `@/` alias | `import { AppIcon } from "@/components/icon/AppIcon"` |

Class names are singular. Names are descriptive.

## Avoid

- Non-standard abbreviations. `ctx` is fine. `mgr`, `hdlr` and `svc` are not.
- Hungarian notation (`strName`, `intCount`).
- Underscores in public identifiers.
- The `I` prefix on TypeScript types.
- Relative parent paths (`../../..`) where the `@/` alias reaches the same file.
- God objects and god components. A class or component that fetches data, decides business
  rules and renders is three things and should be three files.
- Duplicated menu or action lists. Export one item builder and use it at every call site.
  `deckMenuItems` in `flashcards/library/components/deck-row-menu-items.ts` is the pattern.
- Folders named `utils/`, `helpers/` or `misc/` that collect unrelated code. Name the concern.
