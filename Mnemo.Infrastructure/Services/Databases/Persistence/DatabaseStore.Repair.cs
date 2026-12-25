using System.Globalization;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

public sealed partial class DatabaseStore
{
    /// <summary>How many databases or rows one repair transaction looks at.</summary>
    internal const int RepairBatchSize = 500;

    /// <inheritdoc />
    public Task RepairAsync(CancellationToken cancellationToken = default) => RepairAsync(null, cancellationToken);

    /// <summary>
    /// <see cref="RepairAsync(CancellationToken)"/> with a report after each committed batch of how many
    /// databases and rows have been looked at so far.
    /// </summary>
    internal async Task RepairAsync(IProgress<int>? progress, CancellationToken cancellationToken)
    {
        var wrote = false;
        var looked = 0;
        var skipped = 0;
        try
        {
            await InitializeAsync(cancellationToken).ConfigureAwait(false);
            await SweepOrdersAsync(cancellationToken).ConfigureAwait(false);

            var any = await _notes.ReadSharedAsync(
                (conn, ct) => SqliteCommands.ScalarAsync(conn, null, "SELECT COUNT(*) FROM Databases;", ct),
                cancellationToken).ConfigureAwait(false);
            if (Convert.ToInt64(any, CultureInfo.InvariantCulture) == 0)
                return;

            await RunBatchesAsync(RepairDatabaseBatchAsync).ConfigureAwait(false);
            await RunBatchesAsync(RepairRowBatchAsync).ConfigureAwait(false);

            if (skipped > 0)
                _logger.Warning("Databases", $"The database repair skipped {skipped} records whose notes could not be read.");

            await _notes.WriteSharedAsync(async write =>
            {
                await SqliteCommands.ExecuteAsync(
                    write.Connection,
                    write.Transaction,
                    "DELETE FROM Storage WHERE Key = $key;",
                    write.CancellationToken,
                    ("$key", NoteCommitStore.DatabasesRepairNeededKey)).ConfigureAwait(false);
                return true;
            }, cancellationToken).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.Error("Databases", "The database repair failed and will run again at the next start.", ex);
        }

        if (wrote)
            RaiseCommitted(null);

        async Task RunBatchesAsync(Func<NoteCommitStore.SharedWrite, string?, Task<(int Count, string? Last, int Skipped)>> repair)
        {
            string? last = null;
            while (true)
            {
                var (count, next, bad) = await _notes.WriteSharedAsync(async write =>
                {
                    var before = await TotalChangesAsync(write).ConfigureAwait(false);
                    var result = await repair(write, last).ConfigureAwait(false);
                    wrote |= await TotalChangesAsync(write).ConfigureAwait(false) != before;
                    return result;
                }, cancellationToken).ConfigureAwait(false);
                skipped += bad;
                if (count == 0)
                    break;

                last = next;
                looked += count;
                progress?.Report(looked);
            }
        }
    }

    private static Task<long> TotalChangesAsync(NoteCommitStore.SharedWrite write) =>
        SqliteCommands.TotalChangesAsync(write.Connection, write.Transaction, write.CancellationToken);

    /// <summary>Sets <c>InHostBody</c> from the host's stored body for the next batch of databases after <paramref name="after"/>.</summary>
    private static async Task<(int Count, string? Last, int Skipped)> RepairDatabaseBatchAsync(NoteCommitStore.SharedWrite write, string? after)
    {
        var ct = write.CancellationToken;
        var batch = await SqliteCommands.ListAsync(
            write.Connection,
            write.Transaction,
            "SELECT Id, HostNoteId, InHostBody FROM Databases WHERE ($after IS NULL OR Id > $after) ORDER BY Id LIMIT $limit;",
            reader => (Id: reader.GetString(0), Host: reader.GetString(1), InBody: reader.GetInt32(2) != 0),
            ct,
            ("$after", after),
            ("$limit", RepairBatchSize)).ConfigureAwait(false);
        if (batch.Count == 0)
            return (0, after, 0);

        var skipped = 0;
        var bodies = new Dictionary<string, HashSet<string>?>(StringComparer.Ordinal);
        foreach (var (id, host, inBody) in batch)
        {
            if (!bodies.TryGetValue(host, out var present))
            {
                try
                {
                    var note = await write.GetNoteAsync(host).ConfigureAwait(false);
                    present = note is null ? null : DatabaseNoteParticipant.DatabaseIdsIn(note.Blocks);
                }
                catch (JsonException)
                {
                    present = null;
                    skipped++;
                }

                bodies[host] = present;
            }

            // A missing host leaves its databases as they are. They are not live so the flag is never read.
            if (present is null)
                continue;

            var wanted = present.Contains(id);
            if (wanted != inBody)
                await DatabaseNoteParticipant.SetInHostBodyAsync(write.Connection, write.Transaction, id, wanted, ct).ConfigureAwait(false);
        }

        return (batch.Count, batch[^1].Id, skipped);
    }

    private sealed record StoredProjection(
        string NoteId,
        string Title,
        string? Emoji,
        string? CreatedAt,
        string? ModifiedAt,
        bool NoteStored,
        string? NoteTitle,
        string? NoteEmoji,
        string? NoteCreated,
        string? NoteModified,
        bool NoteValid);

    /// <summary>Rebuilds the projection of the next batch of rows after <paramref name="after"/> from the stored notes.</summary>
    private static async Task<(int Count, string? Last, int Skipped)> RepairRowBatchAsync(NoteCommitStore.SharedWrite write, string? after)
    {
        var ct = write.CancellationToken;
        // json_extract raises on malformed JSON and would fail the whole batch. Each extract is therefore guarded.
        const string sql =
            """
            SELECT r.NoteId, r.Title, r.Emoji, r.CreatedAt, r.ModifiedAt, s.Key IS NOT NULL,
                   CASE WHEN json_valid(s.Value) THEN json_extract(s.Value, '$.Title') END,
                   CASE WHEN json_valid(s.Value) THEN json_extract(s.Value, '$.Emoji') END,
                   CASE WHEN json_valid(s.Value) THEN json_extract(s.Value, '$.CreatedAt') END,
                   CASE WHEN json_valid(s.Value) THEN json_extract(s.Value, '$.ModifiedAt') END,
                   COALESCE(json_valid(s.Value), 1)
            FROM DatabaseRows r
            LEFT JOIN Storage s ON s.Key = 'note_' || r.NoteId
            WHERE ($after IS NULL OR r.NoteId > $after)
            ORDER BY r.NoteId
            LIMIT $limit;
            """;
        var batch = await SqliteCommands.ListAsync(
            write.Connection,
            write.Transaction,
            sql,
            reader => new StoredProjection(
                reader.GetString(0),
                reader.GetString(1),
                Text(reader, 2),
                Text(reader, 3),
                Text(reader, 4),
                reader.GetInt32(5) != 0,
                Text(reader, 6),
                Text(reader, 7),
                Text(reader, 8),
                Text(reader, 9),
                reader.GetInt32(10) != 0),
            ct,
            ("$after", after),
            ("$limit", RepairBatchSize)).ConfigureAwait(false);
        if (batch.Count == 0)
            return (0, after, 0);

        var skipped = 0;
        foreach (var row in batch)
        {
            if (!row.NoteStored)
            {
                if (row.CreatedAt is null && row.ModifiedAt is null)
                    continue;

                await SqliteCommands.ExecuteAsync(
                    write.Connection,
                    write.Transaction,
                    "UPDATE DatabaseRows SET CreatedAt = NULL, ModifiedAt = NULL WHERE NoteId = $note;",
                    ct,
                    ("$note", row.NoteId)).ConfigureAwait(false);
                continue;
            }

            if (!row.NoteValid)
            {
                skipped++;
                continue;
            }

            if (!TryReadNoteTime(row.NoteCreated, out var created) || !TryReadNoteTime(row.NoteModified, out var modified))
            {
                skipped++;
                continue;
            }

            var title = row.NoteTitle ?? string.Empty;
            if (row.Title == title && row.Emoji == row.NoteEmoji && row.CreatedAt == created && row.ModifiedAt == modified)
                continue;

            await DatabaseNoteParticipant.WriteProjectionAsync(write.Connection, write.Transaction, row.NoteId, title, row.NoteEmoji, created, modified, ct).ConfigureAwait(false);
        }

        return (batch.Count, batch[^1].NoteId, skipped);

        static string? Text(SqliteDataReader reader, int ordinal) => reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);
    }

    /// <summary>
    /// A stored note time in the pinned projection form. A note with no time is written as the default time so
    /// repeated runs agree.
    /// </summary>
    private static bool TryReadNoteTime(string? stored, out string pinned)
    {
        var value = default(DateTime);
        if (stored is not null && !DateTime.TryParse(stored, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out value))
        {
            pinned = string.Empty;
            return false;
        }

        pinned = SqlTime.Write(DatabaseSqlMap.NoteTime(value));
        return true;
    }
}
