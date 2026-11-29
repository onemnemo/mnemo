using System.Collections.Generic;

namespace Mnemo.Core.Models.Trash;

/// <param name="Entries">An entry that already existed keeps its batch id.</param>
public sealed record TrashAction(string BatchId, IReadOnlyList<TrashEntry> Entries, int SkippedCount);
