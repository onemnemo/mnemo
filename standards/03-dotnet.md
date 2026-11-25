# .NET and C#

## Language

- Nullable reference types are on in every project. Do not suppress a warning to avoid
  handling null.
- Classes are `sealed` unless a design needs inheritance.
- Use `record` types for immutable data.
- New code reads the time from an injected `TimeProvider`, not from `DateTime.Now` or
  `DateTime.UtcNow`. A test can then control the clock.
- Add a `CancellationToken` parameter to anything long or cancellable and honour it.

## Async

- All I/O and long-running work is `async` and returns `Task` or `Task<T>`.
- Never block on async. No `.Result`, no `.Wait()`, no `GetAwaiter().GetResult()`.
- Use `ConfigureAwait(false)` in `Mnemo.Core` and `Mnemo.Infrastructure`. The Host runs a
  desktop UI shell with a synchronization context, and code that resumes on it can deadlock or
  stall the window. Library code never needs that context.
- Report progress with `IProgress<T>` where a caller can use it.
- Use a concurrent collection such as `ConcurrentDictionary` instead of locking a plain one.

## SQL

- Pass every value as a parameter.
- Interpolate only compile-time constants, such as column lists and table names that exist
  in code.

## Errors

- Throw for exceptional failures. Use `Result` or `Result<T>` from `Mnemo.Core.Models`, or a
  boolean, for expected outcomes.
- Never swallow an exception. An empty catch, or a catch that logs nothing, is a defect.
- Catch at the service or API edge, not in the middle of a call chain.
- Do not use exceptions for control flow.

## Logging

- Log through `ILoggerService` with a category and a message. Pass the exception as the last
  argument, not inside the message text.
- `ILoggerService` takes a finished string and has no template overload, so the message is
  built with string interpolation. Include the identifier of the thing involved. A line such as
  "Failed to load" with no identifier is not useful.
- Do not log note text, card text or other content a user wrote.

## Lifecycle

- Unsubscribe from events and dispose what you own.
- Load heavy resources when they are first needed, not at startup.

## Documentation

- Write an XML `<summary>` on public members. Cover the behaviour and what happens on null, on
  empty and on not found.
- Explain business rules and algorithms that are not obvious. Do not restate the code.
