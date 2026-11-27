using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Search;

/// <summary>One live note as search sees it: its title and the plain text of its blocks.</summary>
public sealed record NoteText(string NoteId, string Title, string Body, string? FolderId, DateTime ModifiedAt);

/// <summary>The plain text of every live note, kept so a query never reads or parses a note body.</summary>
public interface INoteTextIndex
{
    /// <summary>Every live note, newest modified first, brought up to date with storage first.</summary>
    Task<IReadOnlyList<NoteText>> GetAsync(CancellationToken cancellationToken);

    /// <summary>Starts bringing the index up to date in the background and returns at once.</summary>
    void Warm();
}

/// <summary>Plain note text built on first use, then refreshed only for notes a write announced.</summary>
public sealed class NoteTextIndex : INoteTextIndex, IDisposable
{
    private const int LoadBatchSize = 256;
    private const int MaxRounds = 3;

    private readonly INoteSearchSource _source;
    private readonly INoteTrashStore _trash;
    private readonly ILoggerService? _logger;
    private readonly object _sync = new();
    private readonly ConcurrentDictionary<string, NoteText> _entries = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, byte> _dirty = new(StringComparer.Ordinal);
    private Task? _running;
    private volatile IReadOnlyList<NoteText> _snapshot = [];
    private IReadOnlyList<string>? _lastIds;
    private IReadOnlyDictionary<string, string>? _lastHeld;

    public NoteTextIndex(INoteSearchSource source, INoteTrashStore trash, ILoggerService? logger = null)
    {
        _source = source;
        _trash = trash;
        _logger = logger;
        _source.NotesChanged += OnNotesChanged;
    }

    public async Task<IReadOnlyList<NoteText>> GetAsync(CancellationToken cancellationToken)
    {
        for (var round = 0; round < MaxRounds; round++)
        {
            var (task, joined) = StartOrJoin();
            await task.WaitAsync(cancellationToken).ConfigureAwait(false);

            // A refresh already running may have read storage before this call, so one that starts now is needed.
            if (joined)
                await StartOrJoin().Task.WaitAsync(cancellationToken).ConfigureAwait(false);

            if (_dirty.IsEmpty)
                break;
        }

        return _snapshot;
    }

    public void Warm()
    {
        var (task, joined) = StartOrJoin();
        if (!joined)
            task.ContinueWith(
                t =>
                {
                    var error = t.Exception?.GetBaseException();
                    _logger?.Log(LogLevel.Warning, "Search", "Building the note text index in the background failed.", error);
                },
                TaskContinuationOptions.OnlyOnFaulted);
    }

    public void Dispose() => _source.NotesChanged -= OnNotesChanged;

    private (Task Task, bool Joined) StartOrJoin()
    {
        lock (_sync)
        {
            if (_running is { IsCompleted: false } running)
                return (running, true);

            // The build belongs to the index, so a caller that gives up on a search does not stop it.
            _running = Task.Run(RefreshAsync);
            return (_running, false);
        }
    }

    private void OnNotesChanged(string noteId) => _dirty[noteId] = 0;

    private async Task RefreshAsync()
    {
        var dirty = new HashSet<string>(StringComparer.Ordinal);
        foreach (var id in _dirty.Keys)
        {
            if (_dirty.TryRemove(id, out _))
                dirty.Add(id);
        }

        var remaining = new List<string>();
        try
        {
            var ids = await _source.ReadNoteIdsAsync().ConfigureAwait(false);
            var held = await _trash.HeldNoteIdsAsync().ConfigureAwait(false);

            // The id list is the same object while the index row is unchanged, so nothing needs reconciling.
            if (dirty.Count == 0 && ReferenceEquals(ids, _lastIds) && _lastHeld is not null && SameHeld(held, _lastHeld))
                return;

            var live = new List<string>(ids.Count);
            var liveSet = new HashSet<string>(StringComparer.Ordinal);
            foreach (var id in ids)
            {
                if (!held.ContainsKey(id) && liveSet.Add(id))
                    live.Add(id);
            }

            var changed = false;
            foreach (var id in _entries.Keys)
            {
                if (!liveSet.Contains(id))
                    changed |= _entries.TryRemove(id, out _);
            }

            remaining = live.Where(id => dirty.Contains(id) || !_entries.ContainsKey(id)).ToList();
            while (remaining.Count > 0)
            {
                var batch = remaining.GetRange(0, Math.Min(LoadBatchSize, remaining.Count));
                var notes = await _source.ReadNotesAsync(batch).ConfigureAwait(false);
                foreach (var id in batch)
                {
                    if (notes.TryGetValue(id, out var note))
                        _entries[id] = Project(id, note);
                    else
                        _entries.TryRemove(id, out _);
                }

                remaining.RemoveRange(0, batch.Count);
                dirty.ExceptWith(batch);
                changed = true;
            }

            if (changed || _snapshot.Count != _entries.Count)
                _snapshot = [.. live.Select(id => _entries.GetValueOrDefault(id)).OfType<NoteText>().OrderByDescending(n => n.ModifiedAt)];

            _lastIds = ids;
            _lastHeld = held;
        }
        catch
        {
            // Only what was not reloaded yet is owed again.
            foreach (var id in remaining.Concat(dirty))
                _dirty[id] = 0;
            throw;
        }
    }

    private static bool SameHeld(IReadOnlyDictionary<string, string> a, IReadOnlyDictionary<string, string> b) =>
        a.Count == b.Count && a.Keys.All(b.ContainsKey);

    private static NoteText Project(string id, Note note) =>
        new(id, note.Title ?? string.Empty, BodyText(note), note.FolderId, note.ModifiedAt);

    private static string BodyText(Note note)
    {
        if (note.Blocks is not { Count: > 0 })
            return note.Content ?? string.Empty;

        var segments = new List<string>();
        AppendBlockTexts(note.Blocks, segments);
        return string.Join('\n', segments);
    }

    private static void AppendBlockTexts(IEnumerable<Block> blocks, List<string> segments)
    {
        foreach (var block in blocks)
        {
            if (!string.IsNullOrWhiteSpace(block.Content))
                segments.Add(block.Content);

            if (block.Children is { Count: > 0 })
                AppendBlockTexts(block.Children, segments);
        }
    }
}
