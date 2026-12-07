using System.Collections.Generic;

namespace Mnemo.Core.Models.Trash;

/// <param name="Entries">An entry that already existed keeps its batch id.</param>
public sealed record TrashAction(string BatchId, IReadOnlyList<TrashEntry> Entries, int SkippedCount)
{
    /// <summary>
    /// The <see cref="System.Exception.Data"/> key under which a delete that failed partway carries the
    /// <see cref="TrashAction"/> of the items it had already taken, so a caller that can use a partial
    /// result does not lose the batch id. The exception itself is the one the failure raised.
    /// </summary>
    public const string ReachedKey = "Mnemo.TrashAction.Reached";
}
