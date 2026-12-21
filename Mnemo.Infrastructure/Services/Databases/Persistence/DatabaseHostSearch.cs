using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// Finds the stored notes that hold a database's block. A database can move to one of them when its host is destroyed
/// or loses the block.
/// </summary>
internal static class DatabaseHostSearch
{
    /// <summary>A stored note whose row mentions the database id. It is unreadable when its row does not parse.</summary>
    internal sealed record Candidate(string NoteId, bool Readable);

    /// <summary>The ids in the note index. They separate a note from a stray storage row.</summary>
    internal static async Task<HashSet<string>> ReadIndexAsync(SqliteConnection conn, SqliteTransaction tx, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Value FROM Storage WHERE Key = $key";
        cmd.Parameters.AddWithValue("$key", NoteCommitStore.IndexKey);
        var json = await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) as string;
        var ids = json is null ? null : JsonSerializer.Deserialize<List<string>>(json);
        return new HashSet<string>(ids ?? [], StringComparer.Ordinal);
    }

    /// <summary>
    /// The indexed notes that hold the block of <paramref name="databaseId"/> plus the ones that mention the id but
    /// cannot be parsed to tell. The scan matches the id as the note store writes it. An id that needs JSON escaping
    /// is found too.
    /// </summary>
    internal static async Task<List<Candidate>> FindCandidatesAsync(
        SqliteConnection conn, SqliteTransaction tx, IReadOnlySet<string> indexed, string databaseId, CancellationToken ct)
    {
        var encoded = JsonSerializer.Serialize(databaseId);
        encoded = encoded[1..^1];

        // A note with block rows keeps its blocks out of its own value. Its rows are searched too.
        var readable = new Dictionary<string, bool>(StringComparer.Ordinal);
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText =
            @"SELECT substr(Key, 6), Value, 0 FROM Storage
              WHERE Key LIKE 'note\_%' ESCAPE '\'
                AND Key NOT LIKE 'note\_folder\_%' ESCAPE '\'
                AND instr(Value, $encoded) > 0
              UNION ALL
              SELECT b.NoteId, b.Value, 1 FROM NoteBlocks AS b
              WHERE instr(b.Value, $encoded) > 0
                AND EXISTS (SELECT 1 FROM Storage AS s WHERE s.Key = 'note_' || b.NoteId AND json_type(s.Value, '$.Blocks') = 'object')";
        cmd.Parameters.AddWithValue("$encoded", encoded);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            var noteId = reader.GetString(0);
            if (!indexed.Contains(noteId) || readable.GetValueOrDefault(noteId))
                continue;

            try
            {
                var blocks = reader.GetInt64(2) == 0
                    ? NoteRecord.Parse(System.Text.Encoding.UTF8.GetBytes(reader.GetString(1)))?.Note.Blocks
                    : JsonSerializer.Deserialize<Block>(reader.GetString(1)) is { } block ? [block] : null;
                if (DatabaseNoteParticipant.DatabaseIdsIn(blocks).Contains(databaseId))
                    readable[noteId] = true;
            }
            catch (JsonException)
            {
                readable.TryAdd(noteId, false);
            }
        }

        var found = new List<Candidate>(readable.Count);
        foreach (var (noteId, isReadable) in readable)
            found.Add(new Candidate(noteId, isReadable));
        return found;
    }

    /// <summary>
    /// Whether making <paramref name="candidateNoteId"/> the host of <paramref name="databaseId"/> would put the
    /// database under itself. That is when the candidate is a row of the database or of a database below it.
    /// </summary>
    /// <param name="hostOverrides">Hosts decided but not yet written, by database id.</param>
    internal static async Task<bool> WouldCycleAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        string candidateNoteId,
        string databaseId,
        IReadOnlyDictionary<string, string> hostOverrides,
        CancellationToken ct)
    {
        var visited = new HashSet<string>(StringComparer.Ordinal);
        var current = candidateNoteId;
        while (visited.Add(current))
        {
            var parent = await ReadTextAsync(conn, tx, "SELECT DatabaseId FROM DatabaseRows WHERE NoteId = $id", current, ct).ConfigureAwait(false);
            if (parent is null)
                return false;
            if (string.Equals(parent, databaseId, StringComparison.Ordinal))
                return true;

            var host = hostOverrides.TryGetValue(parent, out var moved)
                ? moved
                : await ReadTextAsync(conn, tx, "SELECT HostNoteId FROM Databases WHERE Id = $id", parent, ct).ConfigureAwait(false);
            if (host is null)
                return false;

            current = host;
        }

        return false;
    }

    /// <summary>
    /// The note that should host the database. A note in the library comes before one in the trash and then the
    /// lowest note id wins. Notes in <paramref name="excluded"/> and notes that would put the database under itself
    /// are skipped. <see cref="HolderChoice.Unreadable"/> is set when a note that mentions the id could not be read.
    /// The caller must then not destroy the database just because no holder was found. With
    /// <paramref name="unheldOnly"/> a note in the trash is never chosen.
    /// </summary>
    internal static async Task<HolderChoice> ChooseAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        string databaseId,
        IReadOnlyList<Candidate> candidates,
        IReadOnlySet<string> excluded,
        IReadOnlyDictionary<string, string> held,
        IReadOnlyDictionary<string, string> hostOverrides,
        CancellationToken ct,
        bool unheldOnly = false)
    {
        var unreadable = false;
        var readable = new List<string>();
        foreach (var candidate in candidates)
        {
            if (excluded.Contains(candidate.NoteId))
                continue;

            if (candidate.Readable)
                readable.Add(candidate.NoteId);
            else
                unreadable = true;
        }

        readable.Sort(StringComparer.Ordinal);
        foreach (var heldPass in unheldOnly ? new[] { false } : new[] { false, true })
        {
            foreach (var noteId in readable)
            {
                if (held.ContainsKey(noteId) != heldPass)
                    continue;

                if (!await WouldCycleAsync(conn, tx, noteId, databaseId, hostOverrides, ct).ConfigureAwait(false))
                    return new HolderChoice(noteId, unreadable);
            }
        }

        return new HolderChoice(null, unreadable);
    }

    /// <summary>
    /// Makes a note the host of a database whose block it holds. A page database takes its name from the page title.
    /// In a note with other content it therefore becomes an inline one that keeps the name. One that comes back from
    /// the trash to a page of that title is on the page it was deleted from and stays a page database.
    /// </summary>
    internal static async Task SetHostAsync(SqliteConnection conn, SqliteTransaction tx, string databaseId, string hostNoteId, CancellationToken ct)
    {
        var placement = await ReadTextAsync(conn, tx, "SELECT Placement FROM Databases WHERE Id = $id", databaseId, ct).ConfigureAwait(false);
        if (placement == DatabaseNames.PlacementPage
            && await NoteCommitStore.ReadNoteAsync(conn, tx, hostNoteId, ct).ConfigureAwait(false) is { } host
            && !DatabaseHolder.HoldsOnly(host.Blocks, databaseId))
        {
            var oldHostId = await ReadTextAsync(conn, tx, "SELECT HostNoteId FROM Databases WHERE Id = $id", databaseId, ct).ConfigureAwait(false);
            var oldHost = await NoteCommitStore.ReadNoteAsync(conn, tx, oldHostId!, ct).ConfigureAwait(false);
            if (!DatabaseHolder.IsHolder(oldHostId!) || oldHost?.Title != host.Title)
            {
                await using var rename = conn.CreateCommand();
                rename.Transaction = tx;
                rename.CommandText = "UPDATE Databases SET Placement = $inline, Title = $title WHERE Id = $id";
                rename.Parameters.AddWithValue("$inline", DatabaseNames.PlacementInline);
                rename.Parameters.AddWithValue("$title", oldHost?.Title ?? string.Empty);
                rename.Parameters.AddWithValue("$id", databaseId);
                await rename.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            }
        }

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "UPDATE Databases SET HostNoteId = $host, InHostBody = 1 WHERE Id = $id";
        cmd.Parameters.AddWithValue("$host", hostNoteId);
        cmd.Parameters.AddWithValue("$id", databaseId);
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    private static async Task<string?> ReadTextAsync(SqliteConnection conn, SqliteTransaction tx, string sql, string id, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$id", id);
        return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) as string;
    }

    /// <summary>The note chosen to host a database, or null when none qualifies.</summary>
    internal sealed record HolderChoice(string? NoteId, bool Unreadable);
}
