namespace Mnemo.Core.Models.Library;

public enum LibraryFolderUpdateResult
{
    Updated,

    NotFound,

    InvalidName,

    UnknownParent,

    WouldLoop,
}
