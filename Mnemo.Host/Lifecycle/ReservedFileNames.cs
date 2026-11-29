using System;
using System.Collections.Generic;

namespace Mnemo.Host.Lifecycle;

// Only the part before the first dot counts. The check ignores case.
public static class ReservedFileNames
{
    private static readonly HashSet<string> Names = new(StringComparer.OrdinalIgnoreCase)
    {
        "CON", "CONIN$", "CONOUT$", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    };

    // Windows also trims the stem, which is why "CON " still opens the console.
    public static bool IsReserved(string name)
    {
        var dot = name.IndexOf('.');
        var stem = dot < 0 ? name : name[..dot];
        return Names.Contains(stem.Trim());
    }
}
