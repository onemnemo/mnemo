namespace Mnemo.Core.Models.Library;

/// <summary>
/// One folder in the tree that notes, decks and mind maps share.
/// </summary>
/// <param name="Id">Opaque text id. Never rewritten once a folder exists.</param>
/// <param name="ParentId">The parent folder, or null at the root. A parent that no longer exists reads as the root.</param>
/// <param name="SortOrder">Position among siblings, lowest first.</param>
public sealed record LibraryFolder(
    string Id,
    string? ParentId,
    string Name,
    int SortOrder,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

/// <summary>
/// One edit to a folder, applied as a whole or not at all.
/// </summary>
/// <param name="Name">The new name, or null to keep the current one.</param>
/// <param name="ParentId">The parent to file the folder under. Null or blank is the root.</param>
/// <param name="Order">The position among the new siblings, or null to keep the place when the parent is the same and go last otherwise.</param>
public sealed record LibraryFolderUpdate(string? Name, string? ParentId, int? Order);
