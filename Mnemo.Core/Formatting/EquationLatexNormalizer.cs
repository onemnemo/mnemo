namespace Mnemo.Core.Formatting;

/// <summary>Used only by the convert-selection flows.</summary>
public static class EquationLatexNormalizer
{
    public static string Normalize(string? input)
    {
        if (string.IsNullOrWhiteSpace(input))
            return string.Empty;

        var trimmed = input.Trim();

        if (trimmed.StartsWith("$$") && trimmed.EndsWith("$$") && trimmed.Length > 4)
            return trimmed[2..^2].Trim();

        if (trimmed.StartsWith('$') && trimmed.EndsWith('$') && trimmed.Length > 2)
            return trimmed[1..^1].Trim();

        return trimmed;
    }
}
