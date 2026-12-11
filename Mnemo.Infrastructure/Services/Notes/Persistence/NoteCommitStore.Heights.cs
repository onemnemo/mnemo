using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>Heights live in their own table so a restore or a rebuild can drop them without touching a note.</summary>
public sealed partial class NoteCommitStore : INoteBlockHeightStore
{
    internal const string HeightsTable = "NoteBlockHeights";

    internal const string HeightsCreateSql =
        """
        CREATE TABLE IF NOT EXISTS NoteBlockHeights (
            NoteId TEXT NOT NULL,
            Profile INTEGER NOT NULL,
            WidthPx INTEGER NOT NULL,
            BlockSid TEXT NOT NULL,
            ContentHash INTEGER NOT NULL,
            Height REAL NOT NULL,
            MeasuredAt INTEGER NOT NULL,
            PRIMARY KEY (NoteId, Profile, WidthPx, BlockSid)
        ) WITHOUT ROWID;
        """;

    private const int WidthsKept = 3;

    public async Task<IReadOnlyList<BlockHeightRow>?> ReadBlockHeightsAsync(
        string noteId, int profile, int widthPx, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var rows = new List<BlockHeightRow>();
        HashSet<string> sids;

        await using (var connection = new SqliteConnection(_connectionString))
        {
            await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
            await SqliteCommands.ExecuteAsync(connection, "PRAGMA busy_timeout=5000;", cancellationToken).ConfigureAwait(false);
            await using var tx = (SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);

            var note = await ReadValueAsync<Note>(connection, tx, NoteKey(noteId), cancellationToken).ConfigureAwait(false);
            if (note is null || await IsNoteHeldAsync(connection, tx, noteId, cancellationToken).ConfigureAwait(false))
                return null;

            sids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var block in note.Blocks ?? [])
                sids.Add(block.Sid);

            await using var cmd = connection.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText =
                "SELECT BlockSid, ContentHash, Height FROM NoteBlockHeights WHERE NoteId = $note AND Profile = $profile AND WidthPx = $width;";
            cmd.Parameters.AddWithValue("$note", noteId);
            cmd.Parameters.AddWithValue("$profile", profile);
            cmd.Parameters.AddWithValue("$width", widthPx);
            await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
                rows.Add(new BlockHeightRow(reader.GetString(0), reader.GetInt64(1), reader.GetDouble(2)));
        }

        if (rows.Exists(r => !sids.Contains(r.Sid)))
        {
            // The sids are read again under the write lock so a commit made since the read is not pruned.
            var current = await WriteAsync(async (conn, tx, ct) =>
            {
                var latest = await ReadValueAsync<Note>(conn, tx, NoteKey(noteId), ct).ConfigureAwait(false);
                if (latest is null)
                    return null;
                var keep = new HashSet<string>((latest.Blocks ?? []).Select(b => b.Sid), StringComparer.Ordinal);
                await PruneStaleHeightsAsync(conn, tx, noteId, keep, ct).ConfigureAwait(false);
                return keep;
            }, cancellationToken).ConfigureAwait(false);
            if (current is not null)
                rows.RemoveAll(r => !current.Contains(r.Sid));
        }

        return rows;
    }

    public Task<bool> WriteBlockHeightsAsync(
        string noteId, int profile, int widthPx, IReadOnlyList<BlockHeightRow> rows, long measuredAtMs, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        ArgumentNullException.ThrowIfNull(rows);

        return WriteAsync(async (conn, tx, ct) =>
        {
            await using (var exists = conn.CreateCommand())
            {
                exists.Transaction = tx;
                exists.CommandText = "SELECT 1 FROM Storage WHERE Key = $key LIMIT 1;";
                exists.Parameters.AddWithValue("$key", NoteKey(noteId));
                if (await exists.ExecuteScalarAsync(ct).ConfigureAwait(false) is null ||
                    await IsNoteHeldAsync(conn, tx, noteId, ct).ConfigureAwait(false))
                    return false;
            }

            if (rows.Count == 0)
                return true;

            await using (var upsert = conn.CreateCommand())
            {
                upsert.Transaction = tx;
                upsert.CommandText =
                    """
                    INSERT INTO NoteBlockHeights (NoteId, Profile, WidthPx, BlockSid, ContentHash, Height, MeasuredAt)
                    VALUES ($note, $profile, $width, $sid, $hash, $height, $at)
                    ON CONFLICT (NoteId, Profile, WidthPx, BlockSid)
                    DO UPDATE SET ContentHash = excluded.ContentHash, Height = excluded.Height, MeasuredAt = excluded.MeasuredAt;
                    """;
                var sid = upsert.Parameters.Add("$sid", SqliteType.Text);
                var hash = upsert.Parameters.Add("$hash", SqliteType.Integer);
                var height = upsert.Parameters.Add("$height", SqliteType.Real);
                upsert.Parameters.AddWithValue("$note", noteId);
                upsert.Parameters.AddWithValue("$profile", profile);
                upsert.Parameters.AddWithValue("$width", widthPx);
                upsert.Parameters.AddWithValue("$at", measuredAtMs);
                foreach (var row in rows)
                {
                    sid.Value = row.Sid;
                    hash.Value = row.Hash;
                    height.Value = row.Height;
                    await upsert.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
                }
            }

            // One pass over the rows of the note. A lookup per row made a write of 4,000 blocks take seconds under
            // the write lock.
            await using var prune = conn.CreateCommand();
            prune.Transaction = tx;
            prune.CommandText =
                $"""
                DELETE FROM NoteBlockHeights
                WHERE NoteId = $note AND Profile = $profile
                  AND (BlockSid, WidthPx) IN (
                      SELECT BlockSid, WidthPx FROM (
                          SELECT BlockSid, WidthPx,
                                 ROW_NUMBER() OVER (PARTITION BY BlockSid ORDER BY MeasuredAt DESC, WidthPx DESC) AS Rank
                          FROM NoteBlockHeights
                          WHERE NoteId = $note AND Profile = $profile)
                      WHERE Rank > {WidthsKept});
                """;
            prune.Parameters.AddWithValue("$note", noteId);
            prune.Parameters.AddWithValue("$profile", profile);
            await prune.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            return true;
        }, cancellationToken);
    }

    private static async Task PruneStaleHeightsAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, HashSet<string> keep, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText =
            "DELETE FROM NoteBlockHeights WHERE NoteId = $note AND BlockSid NOT IN (SELECT value FROM json_each($sids));";
        cmd.Parameters.AddWithValue("$note", noteId);
        cmd.Parameters.AddWithValue("$sids", JsonSerializer.Serialize(keep));
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    private static async Task DeleteHeightsAsync(
        SqliteConnection conn, SqliteTransaction tx, IEnumerable<string> noteIds, CancellationToken ct)
    {
        if (!await SqliteCommands.TableExistsAsync(conn, tx, HeightsTable, ct).ConfigureAwait(false))
            return;

        foreach (var noteId in noteIds)
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "DELETE FROM NoteBlockHeights WHERE NoteId = $note;";
            cmd.Parameters.AddWithValue("$note", noteId);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }
    }
}
