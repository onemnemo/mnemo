using Mnemo.Core.Models;
using Mnemo.Core.Models.Library;

namespace Mnemo.Core.Services;

/// <summary>
/// The folder tree shared by notes, decks and mind maps. Folders the trash holds are invisible here.
/// </summary>
public interface ILibraryFolderService
{
    /// <summary>Every live folder, ordered by parent position then name.</summary>
    Task<IReadOnlyList<LibraryFolder>> ListAsync(CancellationToken cancellationToken = default);

    /// <summary>One live folder, or null when it does not exist or the trash holds it.</summary>
    Task<LibraryFolder?> GetAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>
    /// Creates a folder after the last sibling under <paramref name="parentId"/>. Fails on a blank
    /// name or a parent that is not live.
    /// </summary>
    Task<Result<LibraryFolder>> CreateAsync(
        string name,
        string? parentId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Renames, moves and places a folder in one write. Nothing changes when any part is refused: a
    /// blank name, an unknown folder or parent, or a move that would put a folder inside itself.
    /// </summary>
    Task<LibraryFolderUpdateResult> UpdateAsync(string id, LibraryFolderUpdate update, CancellationToken cancellationToken = default);
}
