# Testing and verification

## What gets a test

- Business logic in Infrastructure.
- Every pure function in the web tree: tree building, tallying, mappers, command builders,
  parsers and schedulers.
- Edge cases and failure paths, not only the success path.
- A new pure function gets a test. UI wiring does not need one.
- A test does not depend on an implementation detail. It survives a rewrite of the code it
  covers.
- A test does not need an external service. Use a test double.

## Upgrade tests

A change to a stored schema or a stored shape comes with a test that opens a database written
in the older schema and loads it with the new code. Examples are `FlashcardStoreUpgradeTests`
and `MindmapStoreUpgradeTests`.

## Running the checks

From the repository root:

```bash
dotnet build MnemoApp.sln -c Release
dotnet test MnemoApp.sln -c Release --no-build
```

From `mnemo-web`:

```bash
npx tsc -b
npx oxlint src
npx vitest run
```

CI runs the same checks.

## Test stack

- .NET tests use xUnit. Host endpoint tests use `Microsoft.AspNetCore.TestHost`.
- Fakes are written by hand. There is no mocking library.
- Web tests use vitest. `src/test/setup.ts` is the shared setup.
- A web test that touches the DOM starts with `// @vitest-environment jsdom`. There is no
  project-wide setting.
- Component tests render with `createRoot` from `react-dom/client` and `act` from `react`.
  They clean up in `afterEach` by unmounting and removing the container.
  `@testing-library/react` is not a dependency.

## Windows

- Run .NET commands that take `/p:` arguments from PowerShell. Git bash rewrites that form.
- A debugger or a running app can lock `Mnemo.Host/bin` and fail the copy step after a
  successful compile. Build with a scratch `OutDir` instead. Keep the trailing backslash and use
  a path without spaces:

  ```powershell
  dotnet build MnemoApp.sln -c Release /p:OutDir=C:\scratch\mnemo-out\
  ```

- `-o` on the test project alone is not enough, because referenced projects still build into
  their own `bin`.

## Verifying a change

- Run the change against saved data from an older version, not only a fresh profile. Old rows
  are where a new view breaks.
- Set `MNEMO_DATA_DIR` to an empty folder to run the app against a scratch profile. Import a
  `.mnemo` package to fill it.
- Before blaming new styling for a visual problem, check whether the screen shows old content.
- Report what you ran and what it printed. If part of the suite was skipped, say so.

## Performance claims

- A performance number comes with proof, from the same run, that the output was correct.
  Name the count and the value it should have. A result near zero is void, not a win.
- When two configurations are compared, their output counts match.
- Both configurations run in the same process, in balanced order (A, B, B, A).
- Do not compare runs from different process launches.

The full protocol is in [benchmarking.md](benchmarking.md).
