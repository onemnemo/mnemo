# Architecture and layering

## Layers

| Project | What it holds | May depend on |
|---|---|---|
| `Mnemo.Core` | Interfaces, models, enums, contracts. No implementations. | nothing in this repository |
| `Mnemo.Infrastructure` | Implementations: storage, services, modules, language packs. | Core |
| `Mnemo.Host` | The loopback HTTP API and the desktop shell that hosts the web UI. | Core, Infrastructure |
| `mnemo-web` | The React single page app. | the Host HTTP API |

- `Mnemo.Core` never references `Mnemo.Infrastructure` or `Mnemo.Host`.
- Implementation lives in Infrastructure. Presentation lives in `mnemo-web`.
- No circular dependencies between projects.
- A Core interface does not expose a type that only one implementation could satisfy.
- `mnemo-web` talks to the Host over HTTP. It does not call .NET services directly.

## Dependency injection

- Consume services through interfaces and receive them by constructor.
- No service locator, no hard-coded singletons, no static mutable state in place of a dependency.
- Do not create a collaborator with `new` inside the class that uses it. Inject it, so a test can
  replace it.

## Modules

A feature is a module: a class implementing `IModule` in `Mnemo.Infrastructure/Modules/<Name>`.
The Host discovers modules at startup. A module registers its services, translation sources,
sidebar items, dashboard widgets and keybind entries through the methods of `IModule`.

- Do not register a feature by editing a central list.
- When other features will need the same capability, add a registry instead of a switch.
- Block types contribute their schema, renderer, serializers and slash entry from one module.
- If adding a feature needs edits in three unrelated files, a seam is missing. Add it.

## Seams

Before merging a feature, count the files that change if storage, the icon set or the rendering
strategy is replaced. It should be the seam and its registration, nothing more.

- Keep the data layer free of React.
- Keep pure logic (tree building, tallying, mapping, command building) in modules that import
  neither React nor the HTTP client.
- Wrap each third party dependency at one point of contact.

## Persisted data

Views render whatever the store returns, including rows written by older versions. Treat
storage as a public contract.

- SQLite holds runtime data. The `.mnemo` ZIP holds portable exports. Keep the two separate.
- Do not store large binaries in SQLite. Store the file and keep its path or id.
- Schemas use `CREATE TABLE IF NOT EXISTS` and never alter an existing file. Add a new column on
  open, guarded by `PRAGMA table_info`. `FlashcardStore.EnsureSchemaVersionAsync` is the
  pattern.
- Persisted enums are append only. `BlockType` and its relatives are on disk. Inserting a member
  renumbers the rest. Check how the converter serializes before changing one.
- Normalize legacy shapes when loading, not in the view. A change that restyles persisted
  content first lists every persisted field that reaches the view.
- Never restore view state (expansion, selection, scroll position) from disk. The two exceptions
  are the view a database had open last and the width chosen for its page. Both are kept on the
  device.
- A backfilled identifier is frozen. Short ids use a fixed alphabet and length, and a test
  guards both. Longer ids are minted for new objects only.

## Security invariants

Do not weaken these.

- SQL values always go in as parameters. Only compile-time constants, such as column lists and
  table names written in code, are interpolated into SQL text.
- Archive import resolves each entry path and rejects any path that leaves the target folder.
  `MnemoPackageService`, `ProfileBackupArchive` and `AnkiPackageReader` each do this. A new
  reader of an archive does the same.
- `Mnemo.Host` binds to the loopback address only, never `0.0.0.0` (see `Program.cs`).
- Unsafe link schemes are rejected at the link mark itself, in both `getAttrs` and `toDOM`,
  and not only in the clipboard sanitizer. A crafted payload rebuilds marks through
  `Slice.fromJSON`, which does not run `getAttrs`, so the render-time check is the one that
  holds. Route every new URL attribute through the same allowlist (`safe-url.ts`).
- The internal paste handler never throws. A throw skips `preventDefault`, and the browser then
  pastes the raw HTML without sanitizing it.
