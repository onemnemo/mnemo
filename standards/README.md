# Mnemo standards

These files are the source of truth for how Mnemo is built. Read the file that covers what you
are about to touch. [AGENTS.md](../AGENTS.md) at the repository root is the short version.

| File | Covers |
|---|---|
| [00-principles.md](00-principles.md) | The principles the other files are based on |
| [01-architecture.md](01-architecture.md) | Layers and dependency rules, DI, modules, seams, persisted data, security invariants |
| [02-naming-and-structure.md](02-naming-and-structure.md) | Folder layout, the naming table, file size, what to avoid |
| [03-dotnet.md](03-dotnet.md) | C# language rules, async and cancellation, errors, logging, lifecycle |
| [04-web.md](04-web.md) | React and TypeScript, design tokens, components, accessibility, internationalization |
| [05-testing-and-verification.md](05-testing-and-verification.md) | What gets a test, how to run the checks, verifying against real data, performance claims |
| [benchmarking.md](benchmarking.md) | How to measure performance so the result can be trusted |
| [06-comments-and-copy.md](06-comments-and-copy.md) | Comments, the dash rule, user-facing copy |
| [07-git.md](07-git.md) | Commit format, granularity, pull requests |

If a rule conflicts with a principle in `00-principles.md`, report it in the pull request so the
rule can be fixed.
