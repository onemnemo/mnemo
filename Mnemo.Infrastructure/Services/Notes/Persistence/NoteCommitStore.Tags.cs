using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>Tag changes across every note. Each runs in one transaction and leaves edit times alone.</summary>
public sealed partial class NoteCommitStore
{
    public async Task<IReadOnlyList<string>> RenameTagEverywhereAsync(string from, string to, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(from);
        ArgumentException.ThrowIfNullOrWhiteSpace(to);

        var changed = new List<(string NoteId, long Ver)>();
        await WriteAsync(async (conn, tx, ct) =>
        {
            foreach (var noteId in await ReadTaggedNoteIdsAsync(conn, tx, from, ct).ConfigureAwait(false))
            {
                if (await ReadForTagsAsync(conn, tx, noteId, ct).ConfigureAwait(false) is not { } stored)
                    continue;
                if (RenameTagIn(stored.Note.Tags, from, to) is not { } tags)
                    continue;

                await SaveTagsAsync(conn, tx, stored, tags, ct).ConfigureAwait(false);
                changed.Add((noteId, stored.Note.Ver));
            }

            return true;
        }, cancellationToken).ConfigureAwait(false);

        return Announce(changed);
    }

    public async Task<IReadOnlyList<NoteTagPlace>> RemoveTagEverywhereAsync(string tag, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(tag);

        var changed = new List<(string NoteId, long Ver)>();
        var places = await WriteAsync(async (conn, tx, ct) =>
        {
            var removed = new List<NoteTagPlace>();
            foreach (var noteId in await ReadTaggedNoteIdsAsync(conn, tx, tag, ct).ConfigureAwait(false))
            {
                if (await ReadForTagsAsync(conn, tx, noteId, ct).ConfigureAwait(false) is not { } stored)
                    continue;
                var tags = (stored.Note.Tags ?? []).ToList();
                var at = tags.FindIndex(t => string.Equals(t, tag, StringComparison.OrdinalIgnoreCase));
                if (at < 0)
                    continue;

                removed.Add(new NoteTagPlace(noteId, at, tags[at]));
                tags.RemoveAt(at);
                await SaveTagsAsync(conn, tx, stored, tags, ct).ConfigureAwait(false);
                changed.Add((noteId, stored.Note.Ver));
            }

            return removed;
        }, cancellationToken).ConfigureAwait(false);

        Announce(changed);
        return places;
    }

    public async Task<IReadOnlyList<string>> RestoreTagAsync(IReadOnlyList<NoteTagPlace> places, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(places);
        if (places.Count == 0)
            return [];

        var changed = new List<(string NoteId, long Ver)>();
        await WriteAsync(async (conn, tx, ct) =>
        {
            var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
            foreach (var place in places)
            {
                ct.ThrowIfCancellationRequested();
                if (held.ContainsKey(place.NoteId))
                    continue;
                if (await ReadForTagsAsync(conn, tx, place.NoteId, ct).ConfigureAwait(false) is not { } stored)
                    continue;
                var tags = (stored.Note.Tags ?? []).ToList();
                if (tags.Contains(place.Tag, StringComparer.OrdinalIgnoreCase))
                    continue;

                tags.Insert(Math.Clamp(place.Index, 0, tags.Count), place.Tag);
                await SaveTagsAsync(conn, tx, stored, tags, ct).ConfigureAwait(false);
                changed.Add((place.NoteId, stored.Note.Ver));
            }

            return true;
        }, cancellationToken).ConfigureAwait(false);

        return Announce(changed);
    }

    /// <summary>The tags with one renamed, or dropped when the new name is there too. Null when nothing changes.</summary>
    private static List<string>? RenameTagIn(IReadOnlyList<string>? current, string from, string to)
    {
        var tags = (current ?? []).ToList();
        var at = tags.FindIndex(t => string.Equals(t, from, StringComparison.OrdinalIgnoreCase));
        if (at < 0 || tags[at] == to)
            return null;

        var existing = tags.FindIndex(t => string.Equals(t, to, StringComparison.OrdinalIgnoreCase));
        if (existing >= 0 && existing != at)
            tags.RemoveAt(at);
        else
            tags[at] = to;
        return tags;
    }

    // A note that cannot be read is left as it is, so one damaged note does not stop the change on every other note.
    private async Task<StoredNote?> ReadForTagsAsync(SqliteConnection conn, SqliteTransaction tx, string noteId, CancellationToken ct)
    {
        try
        {
            return await ReadStoredAsync(conn, tx, noteId, ct).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is JsonException or NotSupportedException)
        {
            _logger.Log(LogLevel.Warning, "Notes", $"Note {noteId} could not be read, so its tags were not changed.", ex);
            return null;
        }
    }

    private async Task SaveTagsAsync(SqliteConnection conn, SqliteTransaction tx, StoredNote stored, List<string> tags, CancellationToken ct)
    {
        var noteId = stored.Note.NoteId;
        stored.Note.Tags = tags;
        await WriteStoredAsync(conn, tx, noteId, stored, ct).ConfigureAwait(false);
        await NotifyNoteWrittenAsync(conn, tx, stored, true, ct).ConfigureAwait(false);
        HintNote(noteId);
    }

    /// <summary>Goes out after the commit, as a write to one note does.</summary>
    private List<string> Announce(List<(string NoteId, long Ver)> changed)
    {
        var ids = new List<string>(changed.Count);
        foreach (var (noteId, ver) in changed)
        {
            NotesChanged?.Invoke(noteId);
            Raise(NoteChangeKind.Metadata, noteId, ver);
            ids.Add(noteId);
        }

        return ids;
    }

    /// <summary>
    /// The notes, not held by the trash, whose tags hold this one in any case. The match is made here and not in
    /// SQL because SQLite folds case for ASCII letters only.
    /// </summary>
    private static async Task<List<string>> ReadTaggedNoteIdsAsync(SqliteConnection conn, SqliteTransaction tx, string tag, CancellationToken ct)
    {
        var held = await ReadMapAsync(conn, tx, NoteTrashKey, ct).ConfigureAwait(false);
        var ids = new List<string>();
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText =
            """
            SELECT Key, Tags FROM (
                SELECT Key, CASE WHEN json_valid(Value) AND json_type(Value, '$.Tags') = 'array' THEN json_extract(Value, '$.Tags') END AS Tags
                FROM Storage
                WHERE Key IN (SELECT $prefix || value FROM json_each((SELECT Value FROM Storage WHERE Key = $index))))
            WHERE Tags IS NOT NULL
            """;
        cmd.Parameters.AddWithValue("$prefix", NoteKeyPrefix);
        cmd.Parameters.AddWithValue("$index", IndexKey);
        await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            var noteId = reader.GetString(0)[NoteKeyPrefix.Length..];
            if (held.ContainsKey(noteId) || reader.IsDBNull(1))
                continue;
            // A name that is not text is left to the read of the whole note, which skips a damaged one.
            var tags = JsonSerializer.Deserialize<List<JsonElement>>(reader.GetString(1)) ?? [];
            if (tags.Exists(t => t.ValueKind != JsonValueKind.String || string.Equals(t.GetString(), tag, StringComparison.OrdinalIgnoreCase)))
                ids.Add(noteId);
        }

        return ids;
    }
}
