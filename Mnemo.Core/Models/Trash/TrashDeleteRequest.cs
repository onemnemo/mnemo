namespace Mnemo.Core.Models.Trash;

/// <param name="Alone">Leaves items that would go with this one, such as the pages under a page. Another device sends
/// those itself.</param>
public sealed record TrashDeleteRequest(string Kind, string ItemId, bool Alone = false);
