using Mnemo.Core.Models.Library;

namespace Mnemo.Host.Contracts;

/// <summary>A folder in the shared tree.</summary>
public sealed record LibraryFolderDto(string Id, string Name, string? ParentId, int Order)
{
    public static LibraryFolderDto FromModel(LibraryFolder model) => new(model.Id, model.Name, model.ParentId, model.SortOrder);
}

/// <summary>Create and update body. The id comes from the route on update. A missing name keeps the name and a missing order keeps the place or goes last under a new parent.</summary>
public sealed record SaveLibraryFolderDto(string? Name, string? ParentId, int? Order);

/// <summary>One note, deck or map. Only pages carry a parent page and an icon.</summary>
public sealed record LibraryItemDto(string Id, string Kind, string Title, string? FolderId, int Order, string? ParentNoteId, string? Icon = null);

/// <summary>The 503 body while folders are closed. Carries why and where the pre-migration copy is when a run failed.</summary>
public sealed record LibraryMigratingDto(string Error, string Message, string? Failure, string? SnapshotPath);
