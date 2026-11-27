namespace Mnemo.Core.Models.Library;

/// <summary>What <see cref="Mnemo.Core.Services.ILibraryFolderService.UpdateAsync"/> did.</summary>
public enum LibraryFolderUpdateResult
{
    /// <summary>The edit was written.</summary>
    Updated,

    /// <summary>No live folder has the id.</summary>
    NotFound,

    /// <summary>A name was given and it is blank.</summary>
    InvalidName,

    /// <summary>The new parent is not a live folder.</summary>
    UnknownParent,

    /// <summary>The new parent is the folder itself or one of its descendants.</summary>
    WouldLoop,
}
