using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Library;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <summary>Folder access for the flashcard library, over the folder tree notes and mind maps share.</summary>
public interface IFolderRepository
{
    Task<IReadOnlyList<FlashcardFolder>> ListAsync(SqliteConnection conn, CancellationToken cancellationToken);

    /// <exception cref="InvalidOperationException">The save would put a folder inside itself.</exception>
    Task UpsertAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardFolder folder, DateTimeOffset now, CancellationToken cancellationToken);
    Task<bool> DeleteAsync(SqliteConnection conn, SqliteTransaction tx, string folderId, CancellationToken cancellationToken);
}

/// <inheritdoc />
public sealed class FolderRepository : IFolderRepository
{
    public async Task<IReadOnlyList<FlashcardFolder>> ListAsync(SqliteConnection conn, CancellationToken cancellationToken)
    {
        var folders = await LibraryFolderSql.ListLiveAsync(conn, null, cancellationToken).ConfigureAwait(false);
        var list = new List<FlashcardFolder>(folders.Count);
        foreach (var folder in folders)
            list.Add(new FlashcardFolder(folder.Id, folder.Name, folder.ParentId, folder.SortOrder));
        return list;
    }

    public async Task UpsertAsync(SqliteConnection conn, SqliteTransaction tx, FlashcardFolder folder, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var written = await LibraryFolderSql.UpsertAsync(
            conn,
            tx,
            new LibraryFolder(folder.Id, folder.ParentId, folder.Name, folder.Order, now, now),
            cancellationToken).ConfigureAwait(false);

        if (written == LibraryFolderWrite.WouldLoop)
            throw new InvalidOperationException($"Folder '{folder.Id}' cannot be moved inside itself.");
    }

    public Task<bool> DeleteAsync(SqliteConnection conn, SqliteTransaction tx, string folderId, CancellationToken cancellationToken) =>
        LibraryFolderSql.DeleteAsync(conn, tx, folderId, cancellationToken);
}
