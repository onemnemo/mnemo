# Contributing to Mnemo

This page describes how to propose a change to Mnemo.

## Before you start

- **Bugs:** use the [bug report form](https://github.com/onemnemo/mnemo/issues/new?template=bug.yml).
- **Larger changes:** open an issue or an [Ideas discussion](https://github.com/onemnemo/mnemo/discussions/categories/ideas)
  first. A new feature, a change to how data is stored or a visible redesign is easier to agree
  on before the code exists.
- **Translations:** see [TRANSLATING.md](TRANSLATING.md).
- **Security problems:** do not open a public issue. See [SECURITY.md](SECURITY.md).

To build and run Mnemo, follow [Build from source](README.md#build-from-source) in the README.

## Making a change

1. Read the [standards](standards/README.md) for the part of the code you are changing.
2. Keep the pull request to one change. Unrelated cleanup goes in its own pull request.
3. Add tests for new logic and for the bug you fixed.
4. Add a line under `## Unreleased` in [CHANGELOG.md](CHANGELOG.md) if users will notice the
   change.
5. For a visible change, add a screenshot or a short recording to the pull request.

New runtime dependencies need agreement in an issue first. Their license must be compatible
with the AGPLv3.

## AI-assisted contributions

AI tools may be used. The person who opens the pull request is the author and is responsible
for the code.

- Read and understand every line before you open the pull request, and run the checks yourself.
- Say in the pull request whether AI helped. The template asks.
- Do not add `Co-Authored-By` or "Generated with" lines for a tool.

Pull requests that look generated and unreviewed are closed.

## What gets checked

Every pull request runs:

| Check | What it wants |
| --- | --- |
| Build and tests | The web UI and the .NET solution build, lint and pass their tests on Windows, macOS and Linux. |
| Title and commits | `type(scope): subject`, as described in [standards/07-git.md](standards/07-git.md). An unknown scope only warns. |
| Changelog | A new line under `## Unreleased` when the app changes, or the `no-changelog` label from a maintainer. |
| CLA | Your signature on the Contributor License Agreement. |

You can run the commit and changelog checks before pushing:

```bash
node scripts/check-pr.mjs commits main HEAD
node scripts/check-pr.mjs changelog main HEAD
```

## Contributor License Agreement

Before your first pull request is merged, you sign the [CLA](CLA.md). The CLA Assistant bot posts
a link on the pull request. Signing takes one click with your GitHub account. You sign again only
if a new version of the agreement is published.

You keep the copyright to your work. The agreement gives the project owner a license to
distribute it under the project's licenses, including commercial licenses. Every released
version that includes your work stays available under an open source license.

## Other

- Contributions are voluntary and unpaid.
- Maintainers decide what is merged. [GOVERNANCE.md](GOVERNANCE.md) explains how decisions are
  made.
- Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
