using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Library;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Services;

/// <summary>The notes view of the folder tree notes, decks and mind maps share.</summary>
public class NoteFolderService : INoteFolderService
{
    private readonly LibraryStore _store;
    private readonly TimeProvider _time;

    public NoteFolderService(LibraryStore store, TimeProvider? time = null)
    {
        _store = store;
        _time = time ?? TimeProvider.System;
    }

    public async Task<IEnumerable<NoteFolder>> GetAllFoldersAsync()
    {
        var folders = await _store.ReadAsync((conn, ct) => LibraryFolderSql.ListLiveAsync(conn, null, ct)).ConfigureAwait(false);
        return folders.Select(ToNoteFolder).ToList();
    }

    public async Task<NoteFolder?> GetFolderAsync(string folderId)
    {
        var folder = await _store.ReadAsync((conn, ct) => LibraryFolderSql.GetLiveAsync(conn, null, folderId, ct)).ConfigureAwait(false);
        return folder is null ? null : ToNoteFolder(folder);
    }

    public async Task<Result> SaveFolderAsync(NoteFolder folder)
    {
        var now = _time.GetUtcNow();
        var written = await _store.WriteAsync((conn, tx, ct) => LibraryFolderSql.UpsertAsync(
            conn,
            tx,
            new LibraryFolder(folder.FolderId, folder.ParentId, folder.Name, folder.Order, now, now),
            ct)).ConfigureAwait(false);

        return written switch
        {
            LibraryFolderWrite.Written => Result.Success(),
            LibraryFolderWrite.WouldLoop => Result.Failure($"Folder {folder.FolderId} cannot be moved inside itself."),
            _ => Result.Failure($"Folder {folder.FolderId} could not be saved."),
        };
    }

    public async Task<Result> DeleteFolderAsync(string folderId)
    {
        var deleted = await _store.WriteAsync(async (conn, tx, ct) =>
        {
            if (await LibraryFolderSql.DeleteAsync(conn, tx, folderId, ct).ConfigureAwait(false))
                return true;

            // Nothing to delete is a success, but a folder the trash holds is refused.
            var rows = await LibraryFolderSql.ReadParentsAsync(conn, tx, ct).ConfigureAwait(false);
            return !rows.ContainsKey(folderId);
        }).ConfigureAwait(false);

        return deleted
            ? Result.Success()
            : Result.Failure($"Folder {folderId} could not be deleted.");
    }

    private static NoteFolder ToNoteFolder(LibraryFolder folder) => new()
    {
        FolderId = folder.Id,
        Name = folder.Name,
        ParentId = folder.ParentId,
        Order = folder.SortOrder,
    };
}
