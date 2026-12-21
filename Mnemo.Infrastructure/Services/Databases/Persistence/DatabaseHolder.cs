using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// The page a deleted database is put in so it can go to the trash as an ordinary note. Restoring it gives a
/// page with the database, and purging it destroys the database like any other host.
/// </summary>
internal static class DatabaseHolder
{
    /// <summary>The first group of a holder's note id, which is how a holder is told from a page the user made.</summary>
    private const string IdPrefix = "da7aba5e-";

    public static bool IsHolder(string noteId) => noteId.StartsWith(IdPrefix, StringComparison.Ordinal);

    public static Note New(string databaseId, string title, string? folderId, int order) => new()
    {
        NoteId = string.Concat(IdPrefix, Guid.NewGuid().ToString().AsSpan(IdPrefix.Length)),
        Title = title,
        FolderId = folderId,
        Order = order,
        Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload(databaseId), Spans = [InlineSpan.Plain(string.Empty)] }],
    };

    /// <summary>Whether the body is the database's block and nothing else, blank lines aside.</summary>
    public static bool HoldsOnly(IReadOnlyList<Block>? blocks, string databaseId)
    {
        var found = false;
        foreach (var block in blocks ?? [])
        {
            if (block is { Type: BlockType.Database, Payload: DatabasePayload payload } && payload.DatabaseId == databaseId)
                found = true;
            else if (!NoteSummary.IsEmptyBody(null, [block]))
                return false;
        }

        return found;
    }

    /// <summary>
    /// Destroys a holder in the trash, with its entry, once its database lives in another note. A page with
    /// anything else in it stays, and so does one that hosts another database, which would go with it.
    /// </summary>
    public static async Task DestroyIfEmptiedAsync(
        SqliteConnection conn, SqliteTransaction tx, INoteWriteParticipant participant, string noteId, string databaseId, string entryId, CancellationToken ct)
    {
        if (!IsHolder(noteId)
            || await NoteCommitStore.ReadNoteAsync(conn, tx, noteId, ct).ConfigureAwait(false) is not { } note
            || !HoldsOnly(note.Blocks, databaseId)
            || await DatabaseNoteParticipant.HostsAnyAsync(conn, tx, noteId, ct).ConfigureAwait(false))
        {
            return;
        }

        await NoteCommitStore.DestroyNoteRowsAsync(conn, tx, participant, [noteId], entryId, ct).ConfigureAwait(false);
        if (!await SqliteCommands.TableExistsAsync(conn, tx, "TrashEntries", ct).ConfigureAwait(false))
            return;

        // An entry for a folder that took the holder with it stays for the rest of the folder.
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "DELETE FROM TrashEntries WHERE Id = $id AND Kind = $kind AND ItemId = $item;";
        cmd.Parameters.AddWithValue("$id", entryId);
        cmd.Parameters.AddWithValue("$kind", NoteTrashSource.TrashKind);
        cmd.Parameters.AddWithValue("$item", noteId);
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }
}
