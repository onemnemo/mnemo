using System.Collections.Generic;

namespace Mnemo.Core.Models.Trash;

public sealed record TrashPage(IReadOnlyList<TrashListing> Entries, string? NextCursor);
