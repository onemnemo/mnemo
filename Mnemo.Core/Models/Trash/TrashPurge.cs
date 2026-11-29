using System.Collections.Generic;

namespace Mnemo.Core.Models.Trash;

public sealed record TrashPurge(bool Completed, IReadOnlyList<string> BlockingEntryIds)
{
    public static TrashPurge Done() => new(true, []);

    /// <summary>A non-empty list means nothing was mutated.</summary>
    public static TrashPurge Blocked(IReadOnlyList<string> blockingEntryIds) => new(false, blockingEntryIds);
}
