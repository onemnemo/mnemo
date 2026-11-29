namespace Mnemo.Core.Models.Library;

/// <param name="Id">Never rewritten once a folder exists.</param>
/// <param name="ParentId">A parent that no longer exists reads as the root.</param>
public sealed record LibraryFolder(
    string Id,
    string? ParentId,
    string Name,
    int SortOrder,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

/// <summary>Applied as a whole or not at all.</summary>
public sealed record LibraryFolderUpdate(string? Name, string? ParentId, int? Order);
