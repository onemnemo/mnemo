# Principles

The other standards are based on these principles. If a rule contradicts a principle, say so in
the pull request so the rule can be fixed.

## 1. Design for scale

Design data shapes, storage and module seams for more data and more features than exist
today, because they are hard to change later.

Do not add an interface, extension point or configuration option until there is a second user
for it or a concrete need.

## 2. No temporary solutions

If a shortcut cannot be avoided:

1. Keep it behind one seam, so replacing it touches one file.
2. Put a comment at that seam saying what it stands in for, with a link to the issue that
   tracks the fix.
3. Open that issue, with what is wrong and what a fix involves.

Do not fix a data problem in the view. Fix it where the data is written or loaded.

## 3. Modularity

- One file has one job. A reader should be able to change one file without reading its
  neighbours.
- Data and storage code does not depend on the UI.
- When the same list, menu or rule is needed in two places, write it once and call it from both.
- Interfaces live in `Mnemo.Core` and implementations in `Mnemo.Infrastructure`, so an
  implementation can be replaced without touching its callers.

## 4. Performance

- Choose the algorithm and the data shape with large documents in mind before writing code.
- Profile before optimizing existing code.
- A performance result needs proof, from the same run, that the output was correct. See
  [05-testing-and-verification.md](05-testing-and-verification.md).
- Load heavy resources when they are needed, not at startup.
- Cache only when the cost is measured and you know when the cache becomes stale.

## 5. Dependencies

Use a dependency for a hard, general problem that is already solved well, such as SQLite,
ProseMirror's document model, Radix's accessible primitives or the Typst typesetting engine.
Build tools and test tools are fine as dependencies.

Build it ourselves when:

- it is a core feature of Mnemo, such as the editor, the mind map canvas or the
  scheduler,
- the library would force a data model we would have to convert on every call, or
- we only need a small part of a large library.

Every dependency must have a clear license that is compatible with the AGPLv3 and with any
license file in the directory that uses it.

Put each dependency behind our own seam. For example, icons go through `AppIcon`, so changing
the icon set touches one file.

## 6. Rewrites

A rewrite implements what the old code was meant to do. Do not copy its bugs or weak parts.
Improve them, or open an issue describing them.

## 7. Consistency

Every module follows the same naming, layout and conventions. Follow the existing pattern even
when you would have chosen differently. If a convention is wrong, change it everywhere in one
pull request.

## 8. Evidence

Report the commands you ran and their output. Only say tests pass if you ran them. A
performance number without a correctness check is not accepted.
