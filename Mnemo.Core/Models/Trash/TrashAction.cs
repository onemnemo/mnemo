using System.Collections.Generic;

namespace Mnemo.Core.Models.Trash;

/// <param name="Entries">An entry that already existed keeps its batch id.</param>
public sealed record TrashAction(string BatchId, IReadOnlyList<TrashEntry> Entries, int SkippedCount)
{
    /// <summary>
    /// The <see cref="System.Exception.Data"/> key for the <see cref="TrashAction"/> of the items a failed delete had
    /// already taken. It gives the caller the batch id of a partial delete.
    /// </summary>
    public const string ReachedKey = "Mnemo.TrashAction.Reached";
}
