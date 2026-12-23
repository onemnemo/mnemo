using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>What a new note needs to know about every other note, kept in memory so a create does not read the library.</summary>
public sealed partial class NoteCommitStore
{
    private const string FolderKeyPrefix = "note_folder_";

    // Both guarded by _writeGate. A slot is set with its note row.
    private readonly Dictionary<string, NoteSlot> _slots = new(StringComparer.Ordinal);

    // The slots the write in progress set, dropped when it rolls back.
    private readonly HashSet<string> _writtenSlots = new(StringComparer.Ordinal);

    private readonly record struct NoteSlot(string Sid, string? FolderId, int Order, string? ParentNoteId);

    private void SetSlot(string noteId, Note note)
    {
        _slots[noteId] = new NoteSlot(note.Sid ?? string.Empty, note.FolderId, note.Order, note.ParentNoteId);
        _writtenSlots.Add(noteId);
    }

    private void DropWrittenSlots()
    {
        foreach (var noteId in _writtenSlots)
            _slots.Remove(noteId);
    }

    public async Task<int> NextOrderAsync(string? folderId, CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        await _writeGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var writer = _writer ?? throw new InvalidOperationException("Note commit store writer connection is not available.");
            await RefreshSlotsAsync(writer, null, cancellationToken).ConfigureAwait(false);
            var held = await ReadMapAsync(writer, null, NoteTrashKey, cancellationToken).ConfigureAwait(false);

            var folder = string.IsNullOrEmpty(folderId) ? null : folderId;
            var last = -1;
            foreach (var noteId in await ListNoteIdsAsync(writer, null, cancellationToken).ConfigureAwait(false))
            {
                if (_slots.TryGetValue(noteId, out var slot)
                    && slot.Order > last
                    && string.Equals(string.IsNullOrEmpty(slot.FolderId) ? null : slot.FolderId, folder, StringComparison.Ordinal)
                    && !held.ContainsKey(noteId))
                    last = slot.Order;
            }

            return last + 1;
        }
        finally
        {
            _writeGate.Release();
        }
    }

    /// <summary>The sids no new note may take. A note the trash holds keeps its sid.</summary>
    private async Task<HashSet<string>> ReadNoteSidsAsync(SqliteConnection conn, SqliteTransaction tx, string exceptNoteId, CancellationToken ct)
    {
        await RefreshSlotsAsync(conn, tx, ct).ConfigureAwait(false);
        var sids = new HashSet<string>(_slots.Count, StringComparer.Ordinal);
        foreach (var (noteId, slot) in _slots)
        {
            if (slot.Sid.Length > 0 && noteId != exceptNoteId)
                sids.Add(slot.Sid);
        }

        return sids;
    }

    /// <summary>
    /// Matches the slots to the stored notes. Another connection can add or purge a note, so the keys are always
    /// read. That takes the index of the table alone, and only a note without a slot has its value read. A note that
    /// another connection changes in place keeps its old slot. Every note write goes through this store, so that does not happen today.
    /// </summary>
    private async Task RefreshSlotsAsync(SqliteConnection conn, SqliteTransaction? tx, CancellationToken ct)
    {
        var stored = new HashSet<string>(_slots.Count, StringComparer.Ordinal);
        var missing = new List<string>();
        await using (var cmd = conn.CreateCommand())
        {
            cmd.Transaction = tx;
            // The character after an underscore ends the range.
            cmd.CommandText = "SELECT Key FROM Storage WHERE Key > 'note_' AND Key < 'note`'";
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
            {
                var key = reader.GetString(0);
                if (key.StartsWith(FolderKeyPrefix, StringComparison.Ordinal))
                    continue;

                var noteId = key[NoteKeyPrefix.Length..];
                stored.Add(noteId);
                if (!_slots.ContainsKey(noteId))
                    missing.Add(noteId);
            }
        }

        if (_slots.Count + missing.Count > stored.Count)
        {
            foreach (var noteId in _slots.Keys)
            {
                if (!stored.Contains(noteId))
                    _slots.Remove(noteId);
            }
        }

        if (missing.Count == 0)
            return;

        var heads = await ReadHeadsAsync(conn, tx, missing, ct).ConfigureAwait(false);
        foreach (var noteId in missing)
        {
            // A note that does not parse gets an empty slot, so it is not read again on every create.
            var head = heads.GetValueOrDefault(noteId);
            _slots[noteId] = new NoteSlot(head?.Sid ?? string.Empty, head?.FolderId, head?.Order ?? 0, head?.ParentNoteId);
        }
    }
}
