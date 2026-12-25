using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Library;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Services;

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
        var row = ToRow(folder);
        return Answer(folder, await _store.WriteAsync((conn, tx, ct) => LibraryFolderSql.UpsertAsync(conn, tx, row, ct)).ConfigureAwait(false));
    }

    public async Task<Result> SaveFolderIfUnchangedAsync(NoteFolder folder, NoteFolder? expected)
    {
        var row = ToRow(folder);
        var written = await _store.WriteAsync<LibraryFolderWrite?>(async (conn, tx, ct) =>
        {
            var stored = await LibraryFolderSql.GetLiveAsync(conn, tx, folder.FolderId, ct).ConfigureAwait(false);
            var unchanged = stored is null
                ? expected is null
                : expected is not null && stored.Name == expected.Name && stored.ParentId == expected.ParentId && stored.SortOrder == expected.Order;
            return unchanged ? await LibraryFolderSql.UpsertAsync(conn, tx, row, ct).ConfigureAwait(false) : null;
        }).ConfigureAwait(false);
        return written is { } answer
            ? Answer(folder, answer)
            : Result.Failure($"Folder {folder.FolderId} was changed in the meantime.");
    }

    private LibraryFolder ToRow(NoteFolder folder)
    {
        var now = _time.GetUtcNow();
        return new LibraryFolder(folder.FolderId, folder.ParentId, folder.Name, folder.Order, now, now);
    }

    private static Result Answer(NoteFolder folder, LibraryFolderWrite written) =>
        written switch
        {
            LibraryFolderWrite.Written => Result.Success(),
            LibraryFolderWrite.WouldLoop => Result.Failure($"Folder {folder.FolderId} cannot be moved inside itself."),
            _ => Result.Failure($"Folder {folder.FolderId} could not be saved."),
        };

    public async Task<Result> DeleteFolderAsync(string folderId)
    {
        var deleted = await _store.WriteAsync(async (conn, tx, ct) =>
        {
            if (await LibraryFolderSql.DeleteAsync(conn, tx, folderId, ct).ConfigureAwait(false))
                return true;

            // Nothing to delete counts as success. A trashed folder is refused.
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
