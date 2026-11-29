using Mnemo.Core.Models;

namespace Mnemo.Host.Contracts;

/// <summary>The wire Type is the lowercase enum name the browser's toast store keys on.</summary>
public sealed record ToastEventDto(string Type, string Title, string? Description, double DurationMs)
{
    public static ToastEventDto From(ToastType type, TimeSpan duration, string title, string description)
        => new(
            type.ToString().ToLowerInvariant(),
            title,
            string.IsNullOrEmpty(description) ? null : description,
            duration.TotalMilliseconds);
}
