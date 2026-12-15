using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// Keeps <c>InHostBody</c> and the row projection in step with each note write. It reads and writes
/// only through the connection it is given.
/// </summary>
internal sealed class DatabaseNoteParticipant : INoteWriteParticipant
{
    /// <inheritdoc />
    public async Task OnNoteWrittenAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken)
    {
        await SyncInHostBodyAsync(connection, transaction, note, cancellationToken).ConfigureAwait(false);
        await SyncProjectionAsync(connection, transaction, note, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    /// <remarks>
    /// Only a host whose <c>InHostBody</c> may be wrong needs its body. That is when one is 0 or a failure left the
    /// records waiting for a repair. The save then corrects it and hands the database over.
    /// </remarks>
    public async Task<bool> NeedsBodyAsync(SqliteConnection connection, SqliteTransaction transaction, string noteId, CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        cmd.Transaction = transaction;
        cmd.CommandText = "SELECT EXISTS (SELECT 1 FROM Databases WHERE HostNoteId = $host);";
        cmd.Parameters.AddWithValue("$host", noteId);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false)) != 0;
    }

    /// <summary>The ids of the <see cref="BlockType.Database"/> blocks in a body, at any depth.</summary>
    internal static HashSet<string> DatabaseIdsIn(IReadOnlyList<Block>? blocks)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        if (blocks is null)
            return ids;

        var pending = new Stack<IReadOnlyList<Block>>();
        pending.Push(blocks);
        while (pending.Count > 0)
        {
            foreach (var block in pending.Pop())
            {
                if (block.Type == BlockType.Database && block.Payload is DatabasePayload { DatabaseId.Length: > 0 } payload)
                    ids.Add(payload.DatabaseId);
                if (block.Children is { Count: > 0 })
                    pending.Push(block.Children);
            }
        }

        return ids;
    }

    private static async Task SyncInHostBodyAsync(SqliteConnection conn, SqliteTransaction tx, Note note, CancellationToken ct)
    {
        var hosted = new List<(string Id, bool InBody)>();
        await using (var read = conn.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText = "SELECT Id, InHostBody FROM Databases WHERE HostNoteId = $host";
            read.Parameters.AddWithValue("$host", note.NoteId);
            await using var reader = await read.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                hosted.Add((reader.GetString(0), reader.GetInt32(1) != 0));
        }

        if (hosted.Count == 0)
            return;

        var present = DatabaseIdsIn(note.Blocks);
        foreach (var (id, inBody) in hosted)
        {
            var wanted = present.Contains(id);
            if (wanted == inBody)
                continue;

            await SetInHostBodyAsync(conn, tx, id, wanted, ct).ConfigureAwait(false);
        }
    }

    internal static async Task SetInHostBodyAsync(SqliteConnection conn, SqliteTransaction tx, string databaseId, bool inBody, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "UPDATE Databases SET InHostBody = $in WHERE Id = $id";
        cmd.Parameters.AddWithValue("$in", inBody ? 1 : 0);
        cmd.Parameters.AddWithValue("$id", databaseId);
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    private static async Task SyncProjectionAsync(SqliteConnection conn, SqliteTransaction tx, Note note, CancellationToken ct)
    {
        string title;
        string? emoji;
        string? created;
        string? modified;
        await using (var read = conn.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText = "SELECT Title, Emoji, CreatedAt, ModifiedAt FROM DatabaseRows WHERE NoteId = $note";
            read.Parameters.AddWithValue("$note", note.NoteId);
            await using var reader = await read.ExecuteReaderAsync(ct).ConfigureAwait(false);
            if (!await reader.ReadAsync(ct).ConfigureAwait(false))
                return;

            title = reader.GetString(0);
            emoji = reader.IsDBNull(1) ? null : reader.GetString(1);
            created = reader.IsDBNull(2) ? null : reader.GetString(2);
            modified = reader.IsDBNull(3) ? null : reader.GetString(3);
        }

        var newTitle = note.Title ?? string.Empty;
        var newCreated = DatabaseSqlMap.Ts(DatabaseSqlMap.NoteTime(note.CreatedAt));
        var newModified = DatabaseSqlMap.Ts(DatabaseSqlMap.NoteTime(note.ModifiedAt));
        if (title == newTitle && emoji == note.Emoji && created == newCreated && modified == newModified)
            return;

        await using var write = conn.CreateCommand();
        write.Transaction = tx;
        write.CommandText = "UPDATE DatabaseRows SET Title = $title, Emoji = $emoji, CreatedAt = $created, ModifiedAt = $modified WHERE NoteId = $note";
        write.Parameters.AddWithValue("$title", newTitle);
        write.Parameters.AddWithValue("$emoji", (object?)note.Emoji ?? DBNull.Value);
        write.Parameters.AddWithValue("$created", newCreated);
        write.Parameters.AddWithValue("$modified", newModified);
        write.Parameters.AddWithValue("$note", note.NoteId);
        await write.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }
}
