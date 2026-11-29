using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

internal sealed class WindowsSpellingFactAttribute : FactAttribute
{
    private static readonly Lazy<IReadOnlyList<string>> Installed = new(ReadInstalled);

    public WindowsSpellingFactAttribute(string? language = null)
    {
        if (!OperatingSystem.IsWindows())
            Skip = "Windows only";
        else if (Installed.Value.Count == 0)
            Skip = "No Windows spelling languages are installed";
        else if (language is not null && !Installed.Value.Contains(language, StringComparer.OrdinalIgnoreCase))
            Skip = $"{language} is not installed in Windows";
    }

    private static IReadOnlyList<string> ReadInstalled()
    {
        if (!OperatingSystem.IsWindows())
            return [];

        using var engine = new WindowsSpellCheckerEngine(new SilentLogger());
        return engine.Languages;
    }
}

internal sealed class WindowsOnlyFactAttribute : FactAttribute
{
    public WindowsOnlyFactAttribute()
    {
        if (!OperatingSystem.IsWindows())
            Skip = "Windows only";
    }
}
