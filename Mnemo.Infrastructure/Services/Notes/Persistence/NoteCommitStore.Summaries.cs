using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>Runs off the writer connection so a listing does not queue behind writes.</summary>
public sealed partial class NoteCommitStore : INoteSummaryStore
{
    private const int ParseBatchBytes = 4 * 1024 * 1024;

    public async Task<IReadOnlyList<NoteSummary>> ReadSummariesAsync(
        IReadOnlyList<string> noteIds,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(noteIds);
        if (noteIds.Count == 0)
            return [];

        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
        // One transaction so a block row and its note are read from the same moment.
        await using var tx = connection.BeginTransaction(deferred: true);
        var heads = await ReadHeadsAsync(connection, tx, noteIds, cancellationToken).ConfigureAwait(false);
        var onlyRows = await ReadOnlyRowsAsync(connection, tx, heads, cancellationToken).ConfigureAwait(false);

        // Kept in the requested order so notes with the same modified time keep the caller's order.
        var summaries = new List<NoteSummary>(noteIds.Count);
        foreach (var noteId in noteIds)
        {
            if (heads.TryGetValue(noteId, out var head))
                summaries.Add(head.ToSummary(onlyRows.GetValueOrDefault(noteId)));
        }

        return summaries;
    }

    /// <summary>
    /// Keyed by the id in the storage key because the id inside a row can differ. A row that does not parse is left
    /// out.
    /// </summary>
    private async Task<Dictionary<string, NoteHead>> ReadHeadsAsync(
        SqliteConnection conn, SqliteTransaction? tx, IReadOnlyCollection<string> noteIds, CancellationToken ct)
    {
        var keys = new List<string>(noteIds.Count);
        foreach (var noteId in noteIds)
            keys.Add(NoteKey(noteId));

        // Parsed while the read goes on. A note saved before block rows is one long value and parsing it takes as
        // long as reading it.
        var parsing = new List<Task<List<(string NoteId, NoteHead Head)>>>();
        var batch = new List<(string NoteId, byte[] Json)>(ReadBatchSize);
        var batchBytes = 0;
        await using (var cmd = conn.CreateCommand())
        {
            cmd.Transaction = tx;
            // One JSON parameter. One parameter per note would hit the variable limit of SQLite.
            cmd.CommandText = "SELECT Key, Value FROM Storage WHERE Key IN (SELECT value FROM json_each($keys))";
            cmd.Parameters.AddWithValue("$keys", JsonSerializer.Serialize(keys));
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
            {
                if (reader.IsDBNull(1))
                    continue;

                var json = reader.GetFieldValue<byte[]>(1);
                batch.Add((reader.GetString(0)[NoteKeyPrefix.Length..], json));
                batchBytes += json.Length;
                if (batch.Count < ReadBatchSize && batchBytes < ParseBatchBytes)
                    continue;

                // The read waits when parsing falls behind. A library of long notes is then never all in memory.
                if (parsing.Count >= Environment.ProcessorCount)
                    await parsing[^Environment.ProcessorCount].ConfigureAwait(false);
                var full = batch;
                batch = new List<(string, byte[])>(ReadBatchSize);
                batchBytes = 0;
                parsing.Add(Task.Run(() => ParseHeads(full), ct));
            }
        }

        var heads = new Dictionary<string, NoteHead>(noteIds.Count, StringComparer.Ordinal);
        foreach (var (noteId, head) in ParseHeads(batch))
            heads[noteId] = head;
        foreach (var parsed in await Task.WhenAll(parsing).ConfigureAwait(false))
        {
            foreach (var (noteId, head) in parsed)
                heads[noteId] = head;
        }

        return heads;
    }

    private List<(string NoteId, NoteHead Head)> ParseHeads(List<(string NoteId, byte[] Json)> notes)
    {
        var heads = new List<(string, NoteHead)>(notes.Count);
        foreach (var (noteId, json) in notes)
        {
            try
            {
                if (NoteHead.Parse(json) is { } head)
                    heads.Add((noteId, head));
            }
            catch (JsonException ex)
            {
                _logger.Log(LogLevel.Warning, "Notes", $"Left note {noteId} out of a list because it does not parse.", ex);
            }
        }

        return heads;
    }

    /// <summary>The blocks of the notes with exactly one block row. They decide whether the note is empty.</summary>
    private async Task<Dictionary<string, Block>> ReadOnlyRowsAsync(
        SqliteConnection conn, SqliteTransaction tx, Dictionary<string, NoteHead> heads, CancellationToken ct)
    {
        var rows = new Dictionary<string, Block>(StringComparer.Ordinal);
        var ids = new List<string>();
        foreach (var (noteId, head) in heads)
        {
            if (head.Blocks is { InRows: true, Count: 1 })
                ids.Add(noteId);
        }

        if (ids.Count == 0)
            return rows;

        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT NoteId, Value FROM NoteBlocks WHERE NoteId IN (SELECT value FROM json_each($ids))";
        cmd.Parameters.AddWithValue("$ids", JsonSerializer.Serialize(ids));
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            var noteId = reader.GetString(0);
            try
            {
                if (StorageJson.Parse<Block>(reader, 1) is { } block)
                    rows[noteId] = block;
            }
            catch (JsonException ex)
            {
                _logger.Log(LogLevel.Warning, "Notes", $"The only block of note {noteId} does not parse, so the note is listed as not empty.", ex);
            }
        }

        return rows;
    }
}
