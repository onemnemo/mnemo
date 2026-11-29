namespace Mnemo.Infrastructure.Common;

public static class ImportNaming
{
    public static string NextAvailableName(string baseName, IReadOnlySet<string> usedNames)
    {
        var name = string.IsNullOrWhiteSpace(baseName) ? "Untitled" : baseName.Trim();
        if (!usedNames.Contains(name))
            return name;

        for (var i = 2; ; i++)
        {
            var candidate = $"{name} ({i})";
            if (!usedNames.Contains(candidate))
                return candidate;
        }
    }
}
