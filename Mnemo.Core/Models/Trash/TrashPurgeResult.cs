using System.Collections.Generic;

namespace Mnemo.Core.Models.Trash;

public sealed record TrashPurgeResult(
    string EntryId,
    string Title,
    bool Purged,
    IReadOnlyList<string> BlockingEntryIds);
