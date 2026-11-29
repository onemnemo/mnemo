namespace Mnemo.Core.Services;

/// <remarks>Image references are not always file paths. Browser-edited notes store an asset id that only the host's asset store can resolve. A reference that cannot be located falls back to its alt text.</remarks>
public interface INotePdfImageLocator
{
    string? LocateImageFilePath(string reference);
}
