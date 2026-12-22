using System.Text.Json;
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
        var present = DatabaseIdsIn(note.Blocks);
        var lostBlock = await SyncInHostBodyAsync(connection, transaction, note, present, cancellationToken).ConfigureAwait(false);
        await SyncProjectionAsync(connection, transaction, note, cancellationToken).ConfigureAwait(false);

        if (present.Count > 0)
            await AdoptBlocksAsync(connection, transaction, note, present, cancellationToken).ConfigureAwait(false);
        if (lostBlock.Count > 0)
            await HandOverAsync(connection, transaction, [note.NoteId], lostBlock, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    /// <remarks>A database whose page goes to the trash moves to a live note that also holds its block, so that note can still use it.</remarks>
    public async Task OnNotesHeldAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken)
    {
        var hosted = new List<string>();
        await using (var read = connection.CreateCommand())
        {
            read.Transaction = transaction;
            read.CommandText = "SELECT Id FROM Databases WHERE InHostBody = 1 AND HostNoteId IN (SELECT value FROM json_each($ids));";
            read.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(noteIds));
            await using var reader = await read.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
                hosted.Add(reader.GetString(0));
        }

        if (hosted.Count > 0)
            await HandOverAsync(connection, transaction, noteIds, hosted, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task OnNotesReleasedAsync(SqliteConnection connection, SqliteTransaction transaction, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken)
    {
        await using (var any = connection.CreateCommand())
        {
            any.Transaction = transaction;
            any.CommandText = "SELECT EXISTS (SELECT 1 FROM Databases);";
            if (Convert.ToInt64(await any.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false)) == 0)
                return;
        }

        foreach (var noteId in noteIds)
        {
            Note? note;
            try
            {
                note = await NoteCommitStore.ReadNoteAsync(connection, transaction, noteId, cancellationToken).ConfigureAwait(false);
            }
            catch (JsonException)
            {
                // A damaged body cannot say which databases it holds, and the note still has to come back.
                continue;
            }

            var present = DatabaseIdsIn(note?.Blocks);
            if (present.Count > 0)
                await AdoptBlocksAsync(connection, transaction, note!, present, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <inheritdoc />
    public Task OnNoteWrittenBesideDatabasesAsync(SqliteConnection connection, SqliteTransaction transaction, Note note, CancellationToken cancellationToken) =>
        SyncProjectionAsync(connection, transaction, note, cancellationToken);

    /// <inheritdoc />
    /// <remarks>
    /// Only a host whose <c>InHostBody</c> may be wrong needs its body: one is 0, or a failure left the records
    /// waiting for a repair. The save then corrects it and hands the database over.
    /// </remarks>
    public async Task<bool> NeedsBodyAsync(SqliteConnection connection, SqliteTransaction transaction, string noteId, CancellationToken cancellationToken)
    {
        await using var cmd = connection.CreateCommand();
        cmd.Transaction = transaction;
        cmd.CommandText =
            @"SELECT EXISTS (SELECT 1 FROM Databases WHERE HostNoteId = $host
                AND (InHostBody = 0 OR EXISTS (SELECT 1 FROM Storage WHERE Key = $repair)));";
        cmd.Parameters.AddWithValue("$host", noteId);
        cmd.Parameters.AddWithValue("$repair", NoteCommitStore.DatabasesRepairNeededKey);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false)) != 0;
    }

    internal static async Task<bool> HostsAnyAsync(SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT EXISTS (SELECT 1 FROM Databases WHERE HostNoteId = $host);";
        cmd.Parameters.AddWithValue("$host", noteId);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false)) != 0;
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

    /// <summary>Updates <c>InHostBody</c> for the databases this note hosts, and answers the ones whose block it no longer holds.</summary>
    private static async Task<List<string>> SyncInHostBodyAsync(
        SqliteConnection conn, SqliteTransaction tx, Note note, HashSet<string> present, CancellationToken ct)
    {
        var lostBlock = new List<string>();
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

        foreach (var (id, inBody) in hosted)
        {
            var wanted = present.Contains(id);
            if (wanted == inBody)
                continue;

            await SetInHostBodyAsync(conn, tx, id, wanted, ct).ConfigureAwait(false);
            if (inBody)
                lostBlock.Add(id);
        }

        return lostBlock;
    }

    /// <summary>
    /// Moves a database to this note when the note holds its block and the current host is not using it: the
    /// host dropped the block, its row is gone, or it is in the trash. A live host that still holds the block
    /// keeps the database, so a copy does not take it. A holder that is left with nothing is destroyed.
    /// </summary>
    private async Task AdoptBlocksAsync(
        SqliteConnection conn, SqliteTransaction tx, Note note, HashSet<string> present, CancellationToken ct)
    {
        var elsewhere = new List<(string Id, string Host, bool Dropped)>();
        await using (var read = conn.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText =
                @"SELECT d.Id, d.HostNoteId, d.InHostBody = 0 OR NOT EXISTS (SELECT 1 FROM Storage s WHERE s.Key = 'note_' || d.HostNoteId)
                  FROM Databases d
                  WHERE d.Id IN (SELECT value FROM json_each($ids)) AND d.HostNoteId <> $note";
            read.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(present));
            read.Parameters.AddWithValue("$note", note.NoteId);
            await using var reader = await read.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                elsewhere.Add((reader.GetString(0), reader.GetString(1), reader.GetInt64(2) != 0));
        }

        if (elsewhere.Count == 0)
            return;

        var held = await NoteCommitStore.ReadHeldNoteIdsAsync(conn, tx, ct).ConfigureAwait(false);
        if (held.ContainsKey(note.NoteId))
            return;

        var none = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (id, host, dropped) in elsewhere)
        {
            if (!dropped && !held.ContainsKey(host))
                continue;
            if (await DatabaseHostSearch.WouldCycleAsync(conn, tx, note.NoteId, id, none, ct).ConfigureAwait(false))
                continue;

            await DatabaseHostSearch.SetHostAsync(conn, tx, id, note.NoteId, ct).ConfigureAwait(false);
            if (held.TryGetValue(host, out var entryId))
                await DatabaseHolder.DestroyIfEmptiedAsync(conn, tx, this, host, id, entryId, ct).ConfigureAwait(false);
        }
    }

    /// <summary>
    /// Moves databases to another unheld note that holds their block, when there is one. <paramref name="from"/> are
    /// the notes that just dropped the block or went to the trash.
    /// A trashed holder is not taken: purging it later would find no holder and destroy the database.
    /// </summary>
    private static async Task HandOverAsync(
        SqliteConnection conn, SqliteTransaction tx, IReadOnlyCollection<string> from, List<string> databaseIds, CancellationToken ct)
    {
        var indexed = await DatabaseHostSearch.ReadIndexAsync(conn, tx, ct).ConfigureAwait(false);
        var held = await NoteCommitStore.ReadHeldNoteIdsAsync(conn, tx, ct).ConfigureAwait(false);
        var excluded = from.ToHashSet(StringComparer.Ordinal);
        var none = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var id in databaseIds)
        {
            var candidates = await DatabaseHostSearch.FindCandidatesAsync(conn, tx, indexed, id, ct).ConfigureAwait(false);
            var choice = await DatabaseHostSearch.ChooseAsync(conn, tx, id, candidates, excluded, held, none, ct, unheldOnly: true).ConfigureAwait(false);
            if (choice.NoteId is not null)
                await DatabaseHostSearch.SetHostAsync(conn, tx, id, choice.NoteId, ct).ConfigureAwait(false);
        }
    }

    /// <summary>Stores whether a database's host body holds its block.</summary>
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

    /// <inheritdoc />
    public async Task<DestroyExpansion> ExpandDestroySetAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyCollection<string> ids,
        string? purgingEntryId,
        CancellationToken cancellationToken)
    {
        var requested = new List<string>(ids.Count);
        var requestedSeen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var id in ids)
        {
            if (requestedSeen.Add(id))
                requested.Add(id);
        }

        var databasesByHost = await ReadDatabasesByHostAsync(connection, transaction, cancellationToken).ConfigureAwait(false);
        if (databasesByHost.Count == 0)
            return new DestroyExpansion(requested, [], []);

        var held = await NoteCommitStore.ReadHeldNoteIdsAsync(connection, transaction, cancellationToken).ConfigureAwait(false);

        // A database whose block another stored note holds moves there instead of going. Moving one
        // spares its rows, which can make a note that holds another database's block safe to move to, so
        // the walk and the search repeat until nothing changes.
        var moved = new Dictionary<string, string>(StringComparer.Ordinal);
        var kept = new HashSet<string>(StringComparer.Ordinal);
        var candidatesByDatabase = new Dictionary<string, List<DatabaseHostSearch.Candidate>>(StringComparer.Ordinal);
        HashSet<string>? indexed = null;
        Walk walk;
        while (true)
        {
            walk = await WalkAsync(connection, transaction, requested, databasesByHost, held, purgingEntryId, moved, kept, cancellationToken).ConfigureAwait(false);
            var destroyed = walk.Destroy.ToHashSet(StringComparer.Ordinal);
            var changed = false;
            foreach (var databaseId in walk.Databases)
            {
                if (!candidatesByDatabase.TryGetValue(databaseId, out var candidates))
                {
                    indexed ??= await DatabaseHostSearch.ReadIndexAsync(connection, transaction, cancellationToken).ConfigureAwait(false);
                    candidates = await DatabaseHostSearch.FindCandidatesAsync(connection, transaction, indexed, databaseId, cancellationToken).ConfigureAwait(false);
                    candidatesByDatabase[databaseId] = candidates;
                }

                var choice = await DatabaseHostSearch.ChooseAsync(connection, transaction, databaseId, candidates, destroyed, held, moved, cancellationToken).ConfigureAwait(false);
                if (choice.NoteId is not null)
                {
                    moved[databaseId] = choice.NoteId;
                    changed = true;
                }
                else if (choice.Unreadable)
                {
                    kept.Add(databaseId);
                    changed = true;
                }
            }

            if (!changed)
                break;
        }

        foreach (var (databaseId, hostNoteId) in moved)
            await DatabaseHostSearch.SetHostAsync(connection, transaction, databaseId, hostNoteId, cancellationToken).ConfigureAwait(false);

        return new DestroyExpansion(walk.Destroy, walk.Detached, walk.Databases);
    }

    /// <summary>What a purge takes once the databases in <c>moved</c> and <c>kept</c> are left out of it.</summary>
    private sealed record Walk(List<string> Destroy, List<string> Detached, List<string> Databases);

    /// <summary>
    /// Destroying a row note can destroy databases it hosts, so the walk runs until nothing new turns up.
    /// The requested notes come first in the result.
    /// </summary>
    private static async Task<Walk> WalkAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        List<string> requested,
        Dictionary<string, List<string>> databasesByHost,
        IReadOnlyDictionary<string, string> held,
        string? purgingEntryId,
        Dictionary<string, string> moved,
        HashSet<string> kept,
        CancellationToken ct)
    {
        var destroy = new List<string>(requested);
        var visited = new HashSet<string>(requested, StringComparer.Ordinal);
        var detached = new List<string>();
        var detachedSeen = new HashSet<string>(StringComparer.Ordinal);
        var databases = new List<string>();

        for (var next = 0; next < destroy.Count; next++)
        {
            if (!databasesByHost.TryGetValue(destroy[next], out var databaseIds))
                continue;

            foreach (var databaseId in databaseIds)
            {
                if (moved.ContainsKey(databaseId) || kept.Contains(databaseId))
                    continue;

                databases.Add(databaseId);
                foreach (var rowNoteId in await ReadRowNoteIdsAsync(connection, transaction, databaseId, ct).ConfigureAwait(false))
                {
                    if (visited.Contains(rowNoteId))
                        continue;

                    // A row note another trash entry holds keeps living there, as an ordinary note.
                    if (held.TryGetValue(rowNoteId, out var owner) && !string.Equals(owner, purgingEntryId, StringComparison.Ordinal))
                    {
                        if (detachedSeen.Add(rowNoteId))
                            detached.Add(rowNoteId);
                        continue;
                    }

                    visited.Add(rowNoteId);
                    destroy.Add(rowNoteId);
                }
            }
        }

        return new Walk(destroy, detached, databases);
    }

    /// <inheritdoc />
    public async Task OnNotesDestroyedAsync(
        SqliteConnection connection,
        SqliteTransaction transaction,
        IReadOnlyCollection<string> destroyed,
        IReadOnlyCollection<string> detached,
        IReadOnlyCollection<string> databases,
        CancellationToken cancellationToken)
    {
        if (destroyed.Count == 0 && detached.Count == 0 && databases.Count == 0)
            return;

        var rowOwners = JsonSerializer.Serialize(destroyed.Concat(detached));
        var databasesJson = JsonSerializer.Serialize(databases);

        // The row orders are keyed by database first, so they are found through the rows while those are still here.
        await ExecuteAsync(
            connection,
            transaction,
            "DELETE FROM DatabaseRowOrders WHERE (DatabaseId, NoteId) IN (SELECT DatabaseId, NoteId FROM DatabaseRows WHERE NoteId IN (SELECT value FROM json_each($ids)));",
            [("$ids", rowOwners)],
            cancellationToken).ConfigureAwait(false);
        await ExecuteAsync(
            connection,
            transaction,
            "DELETE FROM DatabaseRowOrders WHERE DatabaseId IN (SELECT value FROM json_each($databases));",
            [("$databases", databasesJson)],
            cancellationToken).ConfigureAwait(false);

        // The projection of a row whose database goes with its host is dropped too, so a row whose note was already gone leaves nothing behind.
        await ExecuteAsync(
            connection,
            transaction,
            "DELETE FROM DatabaseRows WHERE NoteId IN (SELECT value FROM json_each($ids)) OR DatabaseId IN (SELECT value FROM json_each($databases));",
            [("$ids", rowOwners), ("$databases", databasesJson)],
            cancellationToken).ConfigureAwait(false);
        await ExecuteAsync(
            connection,
            transaction,
            "DELETE FROM Databases WHERE Id IN (SELECT value FROM json_each($databases));",
            [("$databases", databasesJson)],
            cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task<IReadOnlySet<string>> FindOwnedNotesAsync(
        SqliteConnection connection,
        SqliteTransaction? transaction,
        IReadOnlyCollection<string> noteIds,
        CancellationToken cancellationToken)
    {
        var owned = new HashSet<string>(StringComparer.Ordinal);
        if (noteIds.Count == 0)
            return owned;

        await using var cmd = connection.CreateCommand();
        cmd.Transaction = transaction;
        cmd.CommandText = "SELECT NoteId FROM DatabaseRows WHERE NoteId IN (SELECT value FROM json_each($ids));";
        cmd.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(noteIds));
        await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            owned.Add(reader.GetString(0));
        return owned;
    }

    private static async Task<Dictionary<string, List<string>>> ReadDatabasesByHostAsync(
        SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        var byHost = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT HostNoteId, Id FROM Databases;";
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            var host = reader.GetString(0);
            if (!byHost.TryGetValue(host, out var list))
                byHost[host] = list = [];
            list.Add(reader.GetString(1));
        }

        return byHost;
    }

    private static async Task<List<string>> ReadRowNoteIdsAsync(
        SqliteConnection conn, SqliteTransaction tx, string databaseId, CancellationToken ct)
    {
        var rows = new List<string>();
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT NoteId FROM DatabaseRows WHERE DatabaseId = $db;";
        cmd.Parameters.AddWithValue("$db", databaseId);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
            rows.Add(reader.GetString(0));
        return rows;
    }

    private static async Task ExecuteAsync(
        SqliteConnection conn, SqliteTransaction tx, string sql, (string Name, object Value)[] parameters, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        foreach (var (name, value) in parameters)
            cmd.Parameters.AddWithValue(name, value);
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }
}
