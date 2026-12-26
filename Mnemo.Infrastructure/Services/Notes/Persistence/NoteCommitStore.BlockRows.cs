using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>
/// A note has one row per top-level block. Saving an edit then writes that block and not the whole note.
/// NoteBlockOrder lists the blocks in order. An entry is the sid of a block and then the sids of the blocks inside
/// it.
/// </summary>
public sealed partial class NoteCommitStore
{
    internal const string BlocksTable = "NoteBlocks";

    internal const string BlockRowsCreateSql =
        """
        CREATE TABLE IF NOT EXISTS NoteBlocks (
            NoteId TEXT NOT NULL,
            Sid TEXT NOT NULL,
            Value TEXT NOT NULL,
            PRIMARY KEY (NoteId, Sid)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS NoteBlockOrder (
            NoteId TEXT PRIMARY KEY,
            Sids TEXT NOT NULL
        );
        """;

    // Neither listed nor stored. A damaged note keeps its rows because they may be all that is left of it.
    private const string StrayBlockRowsSql =
        """
        SELECT NoteId FROM NoteBlockOrder AS o
        WHERE NOT EXISTS (SELECT 1 FROM Storage WHERE Key = 'note_' || o.NoteId)
          AND o.NoteId NOT IN (SELECT value FROM json_each((SELECT Value FROM Storage WHERE Key = 'notes_index')))
        """;

    private const string InsertBlockSql =
        "INSERT INTO NoteBlocks (NoteId, Sid, Value) VALUES ($note, $sid, CAST($value AS TEXT));";

    private const string PutBlockSql =
        """
        INSERT INTO NoteBlocks (NoteId, Sid, Value) VALUES ($note, $sid, CAST($value AS TEXT))
        ON CONFLICT (NoteId, Sid) DO UPDATE SET Value = excluded.Value WHERE Value <> excluded.Value;
        """;

    private const string DeleteBlockSql = "DELETE FROM NoteBlocks WHERE NoteId = $note AND Sid = $sid;";

    private const string UpdateBlockSql =
        """
        UPDATE NoteBlocks SET Value = CAST($value AS TEXT)
        WHERE NoteId = $note AND Sid = $sid AND Value <> CAST($value AS TEXT);
        """;

    private const string MatchesBlockSql =
        "SELECT 1 FROM NoteBlocks WHERE NoteId = $note AND Sid = $sid AND Value = CAST($value AS TEXT);";

    // Off until EnableBlockRowsAsync has a copy of the database from before. A note saved earlier keeps one value.
    private volatile bool _blockRows;

    public async Task<Result<Note?>> LoadAsync(string noteId, CancellationToken cancellationToken = default)
    {
        try
        {
            await InitializeAsync(cancellationToken).ConfigureAwait(false);
            await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
            // The default takes the write lock and would wait for a save.
            await using var tx = connection.BeginTransaction(deferred: true);
            var json = await StorageJson.ReadBytesAsync(connection, tx, NoteKey(noteId), cancellationToken).ConfigureAwait(false);
            if (json is null)
                return Result<Note?>.Failure("Note not found");
            // A row that holds no note is damaged and must not read as missing.
            var stored = NoteRecord.Parse(json) ?? throw new JsonException($"Note {noteId} is stored as null.");
            await FillBlocksAsync(connection, tx, noteId, stored, cancellationToken).ConfigureAwait(false);
            return Result<Note?>.Success(stored.Note);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.Error("Notes", $"Failed to load note {noteId}.", ex);
            return Result<Note?>.Failure($"Failed to load note {noteId}.", ex);
        }
    }

    /// <summary>Everything but the blocks of a note with block rows.</summary>
    private static async Task<StoredNote?> ReadStoredAsync(
        SqliteConnection conn, SqliteTransaction? tx, string noteId, CancellationToken ct)
    {
        var json = await StorageJson.ReadBytesAsync(conn, tx, NoteKey(noteId), ct).ConfigureAwait(false);
        return json is null ? null : NoteRecord.Parse(json);
    }

    private static async Task FillBlocksAsync(
        SqliteConnection conn, SqliteTransaction? tx, string noteId, StoredNote stored, CancellationToken ct)
    {
        if (stored.BlockRows is not { } count)
            return;

        var order = await ReadOrderAsync(conn, tx, noteId, count, ct).ConfigureAwait(false);
        var rows = new Dictionary<string, Block>(count, StringComparer.Ordinal);
        await using (var cmd = conn.CreateCommand())
        {
            cmd.Transaction = tx;
            cmd.CommandText = "SELECT Sid, Value FROM NoteBlocks WHERE NoteId = $note;";
            cmd.Parameters.AddWithValue("$note", noteId);
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                rows[reader.GetString(0)] = StorageJson.Parse<Block>(reader, 1) ?? throw Unreadable(noteId, "a block is empty");
        }

        var blocks = new List<Block>(count);
        foreach (var entry in order)
        {
            if (!rows.Remove(TopSid(entry), out var block))
                throw Unreadable(noteId, $"block {TopSid(entry)} has no row");
            block.Order = blocks.Count;
            blocks.Add(block);
        }

        stored.Note.Blocks = blocks;
    }

    private static async Task<string[]> ReadOrderAsync(
        SqliteConnection conn, SqliteTransaction? tx, string noteId, int count, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Sids FROM NoteBlockOrder WHERE NoteId = $note;";
        cmd.Parameters.AddWithValue("$note", noteId);
        var json = await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) as string;
        var order = json is null ? null : JsonSerializer.Deserialize<string[]>(json);
        return order is not null && order.Length == count
            ? order
            : throw Unreadable(noteId, $"it has {count} blocks and lists {order?.Length ?? 0}");
    }

    /// <summary>Null when there is no such note.</summary>
    private static async Task<HashSet<string>?> ReadTopSidsAsync(
        SqliteConnection conn, SqliteTransaction? tx, string noteId, CancellationToken ct)
    {
        var stored = await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
        if (stored is null)
            return null;
        var sids = stored.BlockRows is { } count
            ? (await ReadOrderAsync(conn, tx, noteId, count, ct).ConfigureAwait(false)).Select(TopSid)
            : (stored.Note.Blocks ?? []).Select(block => block.Sid);
        return sids.ToHashSet(StringComparer.Ordinal);
    }

    /// <summary>For a change outside the body. The note keeps the format it has.</summary>
    private Task WriteStoredAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, StoredNote stored, CancellationToken ct)
    {
        SetSlot(noteId, stored.Note);
        return StorageJson.WriteAsync(conn, tx, NoteKey(noteId), NoteRecord.ToBytes(stored), ct);
    }

    /// <summary>
    /// For a new body. The sid of a block is the key of its row. Every block must have its own by now.
    /// </summary>
    private async Task WriteWholeAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, Note note, CancellationToken ct)
    {
        if (!_blockRows || note.Blocks is not { Count: > 0 } blocks)
        {
            await DeleteBlockRowsAsync(conn, tx, [noteId], ct).ConfigureAwait(false);
            await WriteStoredAsync(conn, tx, noteId, new StoredNote(note, null), ct).ConfigureAwait(false);
            return;
        }

        Number(blocks, 0);
        var gone = await ReadRowSidsAsync(conn, tx, noteId, ct).ConfigureAwait(false);
        var written = new HashSet<string>(blocks.Count, StringComparer.Ordinal);
        await using (var put = BlockCommand(conn, tx, noteId, PutBlockSql))
        {
            // In key order the rows fill their pages one after the other.
            foreach (var block in blocks.OrderBy(block => block.Sid, StringComparer.Ordinal))
            {
                if (!written.Add(block.Sid))
                    throw new InvalidOperationException($"Note {noteId} has two blocks with the sid {block.Sid}.");
                gone.Remove(block.Sid);
                await ExecuteBlockAsync(put, block, ct).ConfigureAwait(false);
            }
        }

        await DeleteRowsAsync(conn, tx, noteId, gone, ct).ConfigureAwait(false);
        await WriteOrderAsync(conn, tx, noteId, [.. blocks.Select(EntryOf)], ct).ConfigureAwait(false);
        await WriteStoredAsync(conn, tx, noteId, new StoredNote(note, blocks.Count), ct).ConfigureAwait(false);
    }

    /// <summary>Refused when the change does not fit the stored blocks.</summary>
    private async Task<BodyWrite> ApplyToRowsAsync(
        SqliteConnection conn,
        SqliteTransaction tx,
        string noteId,
        StoredNote stored,
        int count,
        NoteContentChange change,
        CancellationToken ct)
    {
        if (!Fits(change, count))
            return BodyWrite.Refused;

        var order = await ReadOrderAsync(conn, tx, noteId, count, ct).ConfigureAwait(false);
        var before = order[..change.From];
        var removed = order[change.From..(change.From + change.Removed)];
        var after = order[(change.From + change.Removed)..];

        var sids = before.Select(TopSid).Concat(change.Blocks.Select(block => block.Sid)).Concat(after.Select(TopSid));
        if (BlockSids.HashOf(sids) != change.SidHash || BlockSids.TryPrepareForCommit(change.Blocks, _sids) is not null)
            return BodyWrite.Refused;

        string[] sent = [.. change.Blocks.Select(EntryOf)];
        if (SharesSid(sent, before) || SharesSid(sent, after))
            return BodyWrite.Refused;

        var gone = removed.Select(TopSid).ToHashSet(StringComparer.Ordinal);
        // The order list does not name such a row and the insert would fail. The editor sends the whole note instead.
        if (await AnyRowAsync(conn, tx, noteId, change.Blocks.Select(block => block.Sid).Where(sid => !gone.Contains(sid)), ct).ConfigureAwait(false))
            return BodyWrite.Refused;

        // Read before the rows are overwritten.
        var touchesDatabases = HoldsDatabaseBlock(change.Blocks)
            || await RowsHoldDatabaseBlockAsync(conn, tx, noteId, gone, ct).ConfigureAwait(false);

        Number(change.Blocks, change.From);
        await using (var insert = BlockCommand(conn, tx, noteId, InsertBlockSql))
        await using (var update = BlockCommand(conn, tx, noteId, UpdateBlockSql))
        await using (var matches = BlockCommand(conn, tx, noteId, MatchesBlockSql))
        {
            foreach (var block in change.Blocks)
            {
                var existed = gone.Remove(block.Sid);
                if (await ExecuteBlockAsync(existed ? update : insert, block, ct).ConfigureAwait(false) == 1)
                    continue;

                // An unchanged row and a missing row both report zero writes. Only the former is safe.
                matches.Parameters["$sid"].Value = block.Sid;
                matches.Parameters["$value"].Value = update.Parameters["$value"].Value;
                if (!existed || await matches.ExecuteScalarAsync(ct).ConfigureAwait(false) is null)
                    throw Unreadable(noteId, $"block {block.Sid} has no row");
            }
        }

        await DeleteRowsAsync(conn, tx, noteId, gone, ct).ConfigureAwait(false);

        // Typing does not change the list. In a long note the list is larger than everything else a save writes.
        if (!removed.SequenceEqual(sent))
            await WriteOrderAsync(conn, tx, noteId, [.. before, .. sent, .. after], ct).ConfigureAwait(false);

        await WriteStoredAsync(conn, tx, noteId, stored with { BlockRows = change.Count }, ct).ConfigureAwait(false);
        return touchesDatabases ? BodyWrite.Written : BodyWrite.WrittenBesideDatabases;
    }

    /// <summary>
    /// A row that does not parse counts as holding one so the whole body is checked. A missing row fails the write
    /// later.
    /// </summary>
    private static async Task<bool> RowsHoldDatabaseBlockAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, IReadOnlyCollection<string> sids, CancellationToken ct)
    {
        if (sids.Count == 0)
            return false;

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Value FROM NoteBlocks WHERE NoteId = $note AND Sid IN (SELECT value FROM json_each($sids));";
        cmd.Parameters.AddWithValue("$note", noteId);
        cmd.Parameters.AddWithValue("$sids", JsonSerializer.Serialize(sids));
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            try
            {
                if (StorageJson.Parse<Block>(reader, 0) is not { } block || HoldsDatabaseBlock([block]))
                    return true;
            }
            catch (JsonException)
            {
                return true;
            }
        }

        return false;
    }

    private static bool Fits(NoteContentChange change, int count) =>
        change.From >= 0 && change.Removed >= 0 && change.From <= count - change.Removed &&
        count - change.Removed + change.Blocks.Count == change.Count;

    private static SqliteCommand BlockCommand(SqliteConnection conn, SqliteTransaction tx, string noteId, string sql)
    {
        var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("$note", noteId);
        cmd.Parameters.Add("$sid", SqliteType.Text);
        cmd.Parameters.Add("$value", SqliteType.Blob);
        return cmd;
    }

    private static Task<int> ExecuteBlockAsync(SqliteCommand cmd, Block block, CancellationToken ct)
    {
        cmd.Parameters["$sid"].Value = block.Sid;
        cmd.Parameters["$value"].Value = JsonSerializer.SerializeToUtf8Bytes(block);
        return cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task<bool> AnyRowAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, IEnumerable<string> sids, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT EXISTS (SELECT 1 FROM NoteBlocks WHERE NoteId = $note AND Sid IN (SELECT value FROM json_each($sids)));";
        cmd.Parameters.AddWithValue("$note", noteId);
        cmd.Parameters.AddWithValue("$sids", JsonSerializer.Serialize(sids));
        return Convert.ToInt64(await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false)) != 0;
    }

    private static async Task<HashSet<string>> ReadRowSidsAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        var sids = new HashSet<string>(StringComparer.Ordinal);
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT Sid FROM NoteBlocks WHERE NoteId = $note;";
        cmd.Parameters.AddWithValue("$note", noteId);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
            sids.Add(reader.GetString(0));
        return sids;
    }

    private static async Task DeleteRowsAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, IEnumerable<string> sids, CancellationToken ct)
    {
        await using var delete = BlockCommand(conn, tx, noteId, DeleteBlockSql);
        foreach (var sid in sids)
        {
            delete.Parameters["$sid"].Value = sid;
            if (await delete.ExecuteNonQueryAsync(ct).ConfigureAwait(false) != 1)
                throw Unreadable(noteId, $"block {sid} has no row");
        }
    }

    private static async Task WriteOrderAsync(
        SqliteConnection conn, SqliteTransaction tx, string noteId, string[] order, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "INSERT OR REPLACE INTO NoteBlockOrder (NoteId, Sids) VALUES ($note, $sids);";
        cmd.Parameters.AddWithValue("$note", noteId);
        cmd.Parameters.AddWithValue("$sids", JsonSerializer.Serialize(order));
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    private static async Task DeleteBlockRowsAsync(
        SqliteConnection conn, SqliteTransaction tx, IEnumerable<string> noteIds, CancellationToken ct)
    {
        // The folder trash purges notes on its own connection. No note store may have opened that database yet.
        if (!await SqliteCommands.TableExistsAsync(conn, tx, BlocksTable, ct).ConfigureAwait(false))
            return;

        foreach (var noteId in noteIds)
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "DELETE FROM NoteBlocks WHERE NoteId = $note; DELETE FROM NoteBlockOrder WHERE NoteId = $note;";
            cmd.Parameters.AddWithValue("$note", noteId);
            await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }
    }

    /// <summary>A version without block rows can purge a note and leave its rows with their text behind.</summary>
    private async Task DropStrayBlockRowsAsync(SqliteConnection conn, CancellationToken ct)
    {
        try
        {
            // Checked first so a normal start does not wait for the write lock.
            if (await SqliteCommands.ScalarAsync(conn, null, StrayBlockRowsSql + " LIMIT 1;", ct).ConfigureAwait(false) is null)
                return;

            // Looked up again under the lock. Another instance may have stored the note since.
            await using var tx = conn.BeginTransaction();
            await SqliteCommands.ExecuteAsync(conn, tx, $"DELETE FROM NoteBlocks WHERE NoteId IN ({StrayBlockRowsSql});", ct).ConfigureAwait(false);
            await SqliteCommands.ExecuteAsync(conn, tx, $"DELETE FROM NoteBlockOrder WHERE NoteId IN ({StrayBlockRowsSql});", ct).ConfigureAwait(false);
            await tx.CommitAsync(ct).ConfigureAwait(false);
        }
        catch (SqliteException ex)
        {
            // The next start tries again.
            _logger.Log(LogLevel.Warning, "Notes", "Removing the block rows of purged notes failed.", ex);
        }
    }

    private static string EntryOf(Block block)
    {
        if (block.Children is not { Count: > 0 })
            return block.Sid;

        var sids = new List<string>();
        Collect(block);
        return string.Join(' ', sids);

        void Collect(Block each)
        {
            sids.Add(each.Sid);
            foreach (var child in each.Children ?? [])
                Collect(child);
        }
    }

    private static string TopSid(string entry)
    {
        var end = entry.IndexOf(' ');
        return end < 0 ? entry : entry[..end];
    }

    private static bool SharesSid(string[] sent, string[] kept)
    {
        var sids = sent.SelectMany(entry => entry.Split(' ')).ToHashSet(StringComparer.Ordinal)
            .GetAlternateLookup<ReadOnlySpan<char>>();
        foreach (var entry in kept)
        {
            foreach (var part in entry.AsSpan().Split(' '))
            {
                if (sids.Contains(entry.AsSpan()[part]))
                    return true;
            }
        }

        return false;
    }

    // The editor numbers every level on a whole save and exports sort by these numbers.
    private static void Number(IReadOnlyList<Block> blocks, int first)
    {
        for (var i = 0; i < blocks.Count; i++)
        {
            blocks[i].Order = first + i;
            if (blocks[i].Children is { Count: > 0 } children)
                Number(children, 0);
        }
    }

    // The same exception as for JSON that does not parse. A reader that skips such a note then skips this one too.
    private static JsonException Unreadable(string noteId, string reason) => new($"Note {noteId} cannot be read: {reason}.");
}
