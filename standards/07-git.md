# Git, commits and pull requests

A commit message is read on GitHub by someone who has never seen the author's machine. Write it
for that reader.

## Subject line

The format is required:

```
type(scope): subject
```

The subject is lowercase and imperative. `overview: build edit mode` is wrong. Write
`feat(overview): build edit mode`.

```
feat(notes): teach the sidebar tree to drag folders into folders
fix(host): answer 409 with the stored version on stale note writes
perf(notes): mint identity for a pasted run in one grouped step
```

- Types in use: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `style`, `build`, `ci`,
  `revert`, `chore`.
- `docs` is documentation only, `style` is formatting with no change in behaviour, `build` is the
  build and dependencies, `ci` is the workflows, and `revert` undoes an earlier commit.
- Scope is the feature area: `notes`, `flashcards`, `mindmap`, `overview`, `settings`,
  `onboarding`, `host`, `web`, `chrome`, `i18n`, `dnd`, `stats`, `release`, `repo`, `transfer`,
  `backup`, `pdf`, `proofing`, `keybinds`, `trash`, `app`, `sync`, `databases`, `library`, `import`,
  `storage`, `ui`, `shell`, `theme`, `brand`, `standards`.
- A new feature area may use a new scope. Add it to the scope list in the same pull request.
- A breaking change, such as a storage format an older version can't open, has `!` before the colon
  and a `BREAKING CHANGE:` line at the end of the body. Example:
  `feat(notes)!: store each block in a separate database row`.
- The subject says what changed for a user, not which function was edited.

The pull request check reads the "Types in use:" and "Scope is the feature area:" lines above.
Keep those labels and the backticked names. A type outside the list fails the check. A scope
outside the list only warns.

## Body

A one-line summary of the change, then one bullet for each distinct part.

- State what changed. Add a reason to a bullet only when the change is not obvious, such as a
  bug fix, a migration, a workaround or a deliberate difference from the usual pattern.
- Skip the summary line when there is one bullet or the subject says it all. Do not bullet a
  single-idea change.
- A small, self-evident change gets a one-line body or none.
- Describe the repository as it is after the commit. Give the constraint or invariant that
  explains why the code has to be this way.

Good reasons describe facts that stay true after the commit:

- why an unusual implementation is needed
- what invariant the code keeps
- what bug or compatibility constraint required the change
- why a simpler alternative cannot be used

```
fix(notes): read the paste progress strings from the namespace they live in

The overlay used the Notes namespace, but the three clipboard keys are
registered under Keybinds, so every user saw raw key strings whenever
more than one image was pasted.
```

## Rules

- No em dashes or en dashes in the subject. Use a comma, parentheses or a new sentence. In the
  body they are discouraged. See `06-comments-and-copy.md`.
- No references to private material: no section numbers, milestone identifiers, or plan or spec
  filenames. Readers of the repository cannot open them.
- No attribution trailers for tools. The person who opens the pull request is the author. Keep
  a `Signed-off-by` line if the author added one. A sign-off is not required.
- The message makes sense without any other context.

## Granularity

Bundle related work into one commit. Do not commit every small step.

- A feature lands in about two or three commits along its natural seams, such as one per
  user-visible surface or one per layer.
- A pure-logic module and the component that is its only consumer go in the same commit.
- A shared primitive changed along the way goes with whatever needed it, unless it stands alone.
- A small follow-up that refines the previous commit is folded into it.
- Apply the same standard when curating a branch before review.

## When to commit

- Commit at a logical boundary: a working, verified unit such as a layer, a user-visible surface
  or a self-contained backend change. Build it and run the tests first.
- Do not commit a half-finished refactor or an unverified change.
- Do not use `--no-verify`. If a hook fails, fix the cause.
- Do not amend or rewrite commits that were already pushed.
- Contributors open pull requests from a fork. Signed commits are expected from maintainers and
  optional for contributors. Maintainers do not skip signing.
- An agent does not push or publish unless asked. Read the message and the diff once more before
  anything is pushed.

## Pull requests

- The title follows the commit subject format.
- The description follows the commit body rules and makes sense to a first-time reader.
- A user-visible change adds a line under `## Unreleased` in `CHANGELOG.md`.
- Fill in [the pull request template](../.github/pull_request_template.md). It asks for the
  verification you ran, and for notes on translations and on saved data from older versions.
