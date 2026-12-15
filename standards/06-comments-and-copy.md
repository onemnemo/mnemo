# Comments and user-facing copy

## Comments

Comment the why, and only when the why is not obvious from the code. Most code needs no comment.

Good:

```ts
// The sweeper runs before the first save, so an empty note is normal, not a fault.
if (!items.length) return null
```

```csharp
/// <summary>Look up a template by id. Returns null if none matches.</summary>
```

Bad:

```ts
// We check this first because otherwise the loop below would crash when the array is empty.
// (narrates reasoning, and the code already says it)

// Added error handling here for the alpha release.
// (a changelog entry, which git records)

// Toolbar with a dropshadow and a glowing border
// (restates the markup)
```

Rules:

- Do not narrate your reasoning ("first we normalise, then we map", "this is tricky because").
- Do not write changelog comments ("changed from X", "previously this used Y").
- A comment stands on its own. Do not refer to a private document, a section number, a plan or a
  spec. Name the thing instead, such as "the formatting toolbar" or "the read path".
- No `TODO`, `FIXME` or `HACK`. Open an issue for the follow-up. A tracked workaround may link
  its public GitHub issue in a comment at the seam.
- Keep a file header to a few lines with the one or two facts a maintainer needs.
- Delete a comment that only repeats the next line.
- Write as one engineer explaining a constraint to another. No padding.
- Write an XML `<summary>` on public C# members covering behaviour and edge cases.

## Dashes

Do not write em dashes or en dashes. Use a comma, parentheses or a new sentence. Do not
replace one with a hyphen or a double hyphen.

- Checked: every user-facing string, every translation file in all six languages, and commit
  subjects and pull request titles.
- Preferred, not checked: code comments, commit bodies and pull request descriptions.

A dash character shown in the UI as the placeholder for an empty value, such as an empty keycap
or a missing date, is rendered content and is allowed.

## User-facing copy

- Every string is a translation key present in `en`, `de`, `es`, `fr`, `ja`, `nb`. See `04-web.md`
  for where the files are and how to add a key.
- Write plain, direct copy with no filler.
