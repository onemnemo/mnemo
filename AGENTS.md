# AGENTS.md

This file summarizes the rules for coding agents working in this repository. The full rules
are in [standards/](standards/README.md).

## The project

Mnemo is a local-first desktop app for notes, flashcards and mind maps.

| Path | Contents |
| --- | --- |
| `Mnemo.Core` | Models and service interfaces. References no other Mnemo project. |
| `Mnemo.Infrastructure` | Service implementations, SQLite storage, import and export, translations. |
| `Mnemo.Host` | The .NET 10 host. Serves a loopback HTTP API and the web UI in a PhotinoX window. |
| `mnemo-web` | The React and TypeScript UI. |
| `*.Tests` | xUnit tests for Infrastructure and Host. Web tests sit next to their source as `*.test.ts(x)`. |
| `standards` | How code in this repository is written. |

## Before you change code

1. Read the standard that covers the area you are changing.
2. Find the code with the code map before searching broadly:

   ```bash
   node scripts/code-map.mjs --list
   node scripts/code-map.mjs <area> --topic <word>
   ```

3. Read the source before saying something exists, is missing or is correct.

## Rules

Rules marked *checked* fail CI. The rest are checked in review.

1. Every string a user can read is a translation key, present in `en`, `de`, `es`, `fr`, `ja` and
   `nb`. *Checked.*
2. `mnemo-web` uses design tokens for colour. No raw colour values.
3. Icons go through `AppIcon`. Never import `lucide-react` directly.
4. No `TODO`, `FIXME` or `HACK`. Open an issue for the follow-up and link it at the seam.
5. No em or en dashes in user-facing text, translations or commit subjects. *Checked.*
6. Commit subjects use `type(scope): subject`. Types and scopes are listed in
   [standards/07-git.md](standards/07-git.md). *Checked.*
7. Commits carry no attribution for tools: no `Co-Authored-By` line for an AI and no "Generated
   with" line. The person who opens the pull request is the author and is responsible for the
   code. *Checked.*
8. Comments and commit messages do not refer to private files, plans or local paths.
9. A performance claim comes with proof, from the same run, that the output was correct.
10. Do not push, open a pull request or publish anything unless the person you work for asked
    you to.

## Verify

From `mnemo-web`:

```bash
npm ci
npx tsc -b
npx oxlint src
npx vitest run
```

From the repository root:

```bash
dotnet build MnemoApp.sln -c Release
dotnet test MnemoApp.sln -c Release --no-build
```

PDF export tests are skipped until the Typst binary is restored with `scripts/restore-typst.sh`
(or `scripts/restore-typst.ps1` on Windows). Notes for Windows shells are in
[standards/05-testing-and-verification.md](standards/05-testing-and-verification.md).

Report what you ran and what it printed. If something was skipped or failed, say so.

## Running the app

The [README](README.md#build-from-source) covers building and running Mnemo for development.
Set `MNEMO_DATA_DIR` to an empty folder to run against a separate profile instead of your own
data.
