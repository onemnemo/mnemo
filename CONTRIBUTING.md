# Contributing to Mnemo

Thank you for wanting to contribute to Mnemo.

Mnemo is a free, open-source, local-first study application founded and maintained by **@torstfugl** under the **@onemnemo** GitHub organization.

Please read this document before opening a pull request.

## Project license

Mnemo is licensed under the GNU Affero General Public License, version 3, and its sync engine under the Functional Source License, version 1.1. `LICENSING.md` explains which applies where.

You retain copyright to your own contributions.

## Project governance

Mnemo uses a founder-led governance model.

The project owner and maintainers may accept, reject, modify, revert, or remove contributions. Contributing does not grant ownership, voting rights, release rights, administrative access, maintainership, or decision-making authority over the official project.

For more detail, see `GOVERNANCE.md`.

## No employment or payment promise

Contributions are voluntary.

Contributing to Mnemo does not create employment, contractor status, partnership, ownership, equity, revenue share, or a guarantee of future payment.

If Mnemo later receives donations, sponsorships, grants, or revenue from optional hosted convenience services, any funding distribution will be handled under a separate written policy.

## Contributor License Agreement

Before your first pull request can be merged, you sign the Contributor License Agreement in `CLA.md`. The CLA Assistant bot posts a link on the pull request, and signing takes one click with your GitHub account. You only sign once.

You keep the copyright to your work. The agreement gives the project the right to distribute your contribution under the project licenses and under commercial licenses, which is how Mnemo pays for its development while staying free to use.

## Pull request checks

Besides the build and tests, every pull request is checked for:

- a title and commit subjects in the `type(scope): subject` form, with the types listed in `standards/07-git.md`. A scope that is not in the list there gives a warning, not a failure
- no em or en dashes in the title or commit messages, and no attribution lines for tools
- a line under `## Unreleased` in `CHANGELOG.md` when the change touches the app (`mnemo-web/src` or a `Mnemo.*` project). A maintainer adds the `no-changelog` label when a change is not something users would notice.

The same checks run locally with `node scripts/check-pr.mjs commits main HEAD` (or `changelog` in place of `commits`).

## Before contributing

Please try to:

1. Read the `README.md`.
2. Read `coding-standard.md` if your change touches code.
3. Search existing issues and pull requests.
4. Open an issue first for large features, architecture changes, or major UI changes.
5. Keep pull requests focused and reasonably small.

## Pull request expectations

A good pull request should:

- explain what changed
- explain why the change is useful
- link related issues when relevant
- include screenshots or recordings for UI changes when possible
- include tests when practical
- avoid unrelated formatting or cleanup
- follow the existing architecture and coding style
- avoid adding large dependencies without discussion

## Architecture and dependency decisions

Mnemo values clean architecture, local-first behavior, modularity, performance, and long-term maintainability.

New dependencies should be intentional. A dependency may be rejected if it adds unnecessary complexity, size, licensing issues, security risk, platform issues, or architectural debt.

## AI-generated contributions

AI-assisted contributions are allowed, but contributors are responsible for the result.

Do not submit generated code, assets, or text unless you understand it, have reviewed it, and have the right to contribute it under the project license.

## Security issues

Please do not publicly disclose security vulnerabilities before giving the maintainers a reasonable chance to respond.

Use the contact instructions in `SECURITY.md`.

## Code of conduct

Participation in Mnemo is covered by `CODE_OF_CONDUCT.md`.

Be kind, be constructive, and remember that this is a passion project maintained by real people.
