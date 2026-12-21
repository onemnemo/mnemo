using System.Text.Json.Serialization;
using Mnemo.Core.Models.Library;

namespace Mnemo.Host.Contracts;

public sealed record LibraryFolderDto(string Id, string Name, string? ParentId, int Order)
{
    public static LibraryFolderDto FromModel(LibraryFolder model) => new(model.Id, model.Name, model.ParentId, model.SortOrder);
}

/// <summary>A missing name keeps the name and a missing order keeps the place or moves the folder last under a new parent.</summary>
public sealed record SaveLibraryFolderDto(string? Name, string? ParentId, int? Order);

/// <summary>
/// One note, deck or map. Only pages have a parent page and an icon. <c>DatabaseId</c> is set on a note that is a
/// database row. <c>PageDatabaseId</c> is set on the page of a database. Both are left out otherwise.
/// </summary>
public sealed record LibraryItemDto(
    string Id,
    string Kind,
    string Title,
    string? FolderId,
    int Order,
    string? ParentNoteId,
    string? Icon = null,
    bool IsEmpty = false,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? DatabaseId = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? PageDatabaseId = null);

/// <summary>Sent with status 503 while folders are closed.</summary>
public sealed record LibraryMigratingDto(string Error, string Message, string? Failure, string? SnapshotPath);
