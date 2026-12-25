using System.Collections.Generic;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface INoteFolderService
{
    Task<IEnumerable<NoteFolder>> GetAllFoldersAsync();
    Task<NoteFolder?> GetFolderAsync(string folderId);
    Task<Result> SaveFolderAsync(NoteFolder folder);

    /// <summary>
    /// Saves the folder only if the stored one still equals <paramref name="expected"/>. Null means the folder must
    /// not exist. The comparison and the write are one transaction. Fails and writes nothing otherwise.
    /// </summary>
    Task<Result> SaveFolderIfUnchangedAsync(NoteFolder folder, NoteFolder? expected);

    Task<Result> DeleteFolderAsync(string folderId);
}
