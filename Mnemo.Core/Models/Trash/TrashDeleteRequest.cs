namespace Mnemo.Core.Models.Trash;

/// <param name="Alone">Leaves what would follow the item, such as the pages under a page. Another device sends those on their own.</param>
public sealed record TrashDeleteRequest(string Kind, string ItemId, bool Alone = false);
