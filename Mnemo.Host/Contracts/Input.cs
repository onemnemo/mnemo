namespace Mnemo.Host.Contracts;

internal static class Input
{
    /// <summary>Clients send both null and empty to mean none.</summary>
    public static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
