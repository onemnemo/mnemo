using Mnemo.Core.Models;
using Mnemo.Core.Models.Library;

namespace Mnemo.Core.Services;

/// <summary>Folders held in the trash are invisible here.</summary>
public interface ILibraryFolderService
{
    Task<IReadOnlyList<LibraryFolder>> ListAsync(CancellationToken cancellationToken = default);

    Task<LibraryFolder?> GetAsync(string id, CancellationToken cancellationToken = default);

    Task<Result<LibraryFolder>> CreateAsync(
        string name,
        string? parentId,
        CancellationToken cancellationToken = default);

    /// <summary>Nothing changes when any part is refused.</summary>
    Task<LibraryFolderUpdateResult> UpdateAsync(string id, LibraryFolderUpdate update, CancellationToken cancellationToken = default);
}
