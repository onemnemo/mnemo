using System.Text.Json;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes;

/// <summary>Only the first item of a run stores its start. Older per-item numbers are never read.</summary>
internal static class NumberedListStart
{
    public const string Key = "listStart";

    private const double Largest = 999_999_999;

    /// <summary>A 0 start counts only at a decimal depth because letter and roman labels have no zero.</summary>
    public static int Of(Block first, int listDepth)
    {
        if (Stored(first) is not int start)
            return 1;
        return start == 0 && listDepth % 3 != 0 ? 1 : start;
    }

    public static int? Stored(Block block)
    {
        if (!block.Meta.TryGetValue(Key, out var value) || value is null)
            return null;
        double? n = value switch
        {
            int i => i,
            long l => l,
            double d => d,
            JsonElement { ValueKind: JsonValueKind.Number } je => je.GetDouble(),
            _ => null
        };
        return n is double v && v >= 0 && v <= Largest && v == System.Math.Floor(v) ? (int)v : null;
    }
}
