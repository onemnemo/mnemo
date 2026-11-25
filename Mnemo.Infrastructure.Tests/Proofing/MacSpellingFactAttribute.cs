using System;
using System.Collections.Generic;
using System.Linq;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Proofing;

/// <summary>
/// A fact that runs on macOS and is skipped everywhere else. A named language that a non-empty
/// system list lacks skips the fact too. An empty list never skips, so the tests fail on it.
/// </summary>
internal sealed class MacSpellingFactAttribute : FactAttribute
{
    private static readonly Lazy<IReadOnlyList<string>> Installed = new(ReadInstalled);

    public MacSpellingFactAttribute(string? language = null)
    {
        if (!OperatingSystem.IsMacOS())
            Skip = "macOS only";
        else if (language is not null && Installed.Value.Count > 0 && !Installed.Value.Contains(language, StringComparer.OrdinalIgnoreCase))
            Skip = $"{language} is not available in macOS";
    }

    private static IReadOnlyList<string> ReadInstalled()
    {
        if (!OperatingSystem.IsMacOS())
            return [];

        return new MacSpellCheckerEngine(new SilentLogger()).Languages;
    }
}
