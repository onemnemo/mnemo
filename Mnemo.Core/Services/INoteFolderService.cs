using System.Collections.Generic;
using System.Threading.Tasks;
using Mnemo.Core.Models;

namespace Mnemo.Core.Services;

public interface INoteFolderService
{
    Task<IEnumerable<NoteFolder>> GetAllFoldersAsync();
    Task<NoteFolder?> GetFolderAsync(string folderId);
    Task<Result> SaveFolderAsync(NoteFolder folder);
    Task<Result> DeleteFolderAsync(string folderId);
}
