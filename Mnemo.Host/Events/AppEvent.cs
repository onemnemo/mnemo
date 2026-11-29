namespace Mnemo.Host.Events;

/// <summary>Type becomes the SSE event name the browser dispatches on.</summary>
public sealed record AppEvent(string Type, object? Data);
