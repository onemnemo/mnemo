using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>The bulk read and change signal a note text cache is built on.</summary>
public sealed partial class NoteCommitStore : INoteSearchSource
{
    private const int ReadBatchSize = 256;

    private static readonly string NoteKeyPrefix = NoteKey(string.Empty);

    private volatile IndexRead? _readIds;

    public event Action<string>? NotesChanged;

    public async Task<IReadOnlyList<string>> ReadNoteIdsAsync(CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT Value FROM Storage WHERE Key = $key";
        cmd.Parameters.AddWithValue("$key", IndexKey);
        var value = await cmd.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) as string;
        if (value is null)
            return [];

        // The same list comes back while the stored index is unchanged, which lets a caller skip its own work.
        var cached = _readIds;
        if (cached is not null && string.Equals(cached.Raw, value, StringComparison.Ordinal))
            return cached.Ids;

        var ids = JsonSerializer.Deserialize<List<string>>(value) ?? [];
        _readIds = new IndexRead(value, ids);
        return ids;
    }

    private sealed record IndexRead(string Raw, IReadOnlyList<string> Ids);

    public async Task<IReadOnlyDictionary<string, Note>> ReadNotesAsync(IReadOnlyList<string> noteIds, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(noteIds);
        var notes = new Dictionary<string, Note>(noteIds.Count, StringComparer.Ordinal);
        if (noteIds.Count == 0)
            return notes;

        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        await using var connection = await OpenReaderAsync(cancellationToken).ConfigureAwait(false);
        for (var offset = 0; offset < noteIds.Count; offset += ReadBatchSize)
        {
            var keys = new string[Math.Min(ReadBatchSize, noteIds.Count - offset)];
            for (var i = 0; i < keys.Length; i++)
                keys[i] = NoteKey(noteIds[offset + i]);

            await using var cmd = connection.CreateCommand();
            cmd.CommandText = "SELECT Key, Value FROM Storage WHERE Key IN (SELECT value FROM json_each($keys))";
            cmd.Parameters.AddWithValue("$keys", JsonSerializer.Serialize(keys));

            await using var reader = await cmd.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                // A row that no longer parses is left out, the way loading it whole leaves it out of the library.
                var noteId = reader.GetString(0)[NoteKeyPrefix.Length..];
                try
                {
                    if (JsonSerializer.Deserialize<Note>(reader.GetString(1)) is { } note)
                        notes[noteId] = note;
                }
                catch (JsonException ex)
                {
                    _logger.Log(LogLevel.Warning, "Notes", $"Left note {noteId} out of the search read because it does not parse.", ex);
                }
            }
        }

        return notes;
    }

    private async Task<SqliteConnection> OpenReaderAsync(CancellationToken cancellationToken)
    {
        var connection = new SqliteConnection(_connectionString);
        try
        {
            await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
            await using var pragma = connection.CreateCommand();
            pragma.CommandText = "PRAGMA busy_timeout=5000;";
            await pragma.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            return connection;
        }
        catch
        {
            await connection.DisposeAsync().ConfigureAwait(false);
            throw;
        }
    }
}
