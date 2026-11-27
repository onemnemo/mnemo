namespace Mnemo.Host.Contracts;

/// <summary>Small readers for request values.</summary>
internal static class Input
{
    /// <summary>The trimmed value, or null when it is null, empty or only whitespace. Clients send either for "none".</summary>
    public static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
