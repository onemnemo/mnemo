using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services;

public class NoteService : INoteService
{
    private readonly IStorageProvider _storage;
    private readonly INoteCommitStore _commits;
    private readonly INoteTrashStore _trash;
    private readonly INoteSummaryStore _summaries;
    private const string IndexKey = "notes_index";

    public NoteService(
        IStorageProvider storage,
        INoteCommitStore commits,
        INoteTrashStore trash,
        INoteSummaryStore summaries)
    {
        _storage = storage;
        _commits = commits;
        _trash = trash;
        _summaries = summaries;
    }

    // Held notes stay in the index for the asset sweep and are filtered out here.
    public async Task<IEnumerable<Note>> GetAllNotesAsync()
    {
        var indexResult = await _storage.LoadAsync<List<string>>(IndexKey);
        if (!indexResult.IsSuccess || indexResult.Value == null)
            return Enumerable.Empty<Note>();

        var held = await _trash.HeldNoteIdsAsync();

        var notes = new List<Note>();
        foreach (var id in indexResult.Value)
        {
            if (held.ContainsKey(id))
                continue;

            var noteResult = await _commits.LoadAsync(id);
            if (noteResult.IsSuccess && noteResult.Value != null)
                notes.Add(noteResult.Value);
        }

        return notes.OrderByDescending(n => n.ModifiedAt);
    }

    // The index says what exists and the trash map says what is hidden.
    public async Task<IReadOnlyList<NoteSummary>> GetAllNoteSummariesAsync()
    {
        var indexResult = await _storage.LoadAsync<List<string>>(IndexKey);
        if (!indexResult.IsSuccess || indexResult.Value == null)
            return [];

        var held = await _trash.HeldNoteIdsAsync();

        var live = new List<string>(indexResult.Value.Count);
        foreach (var id in indexResult.Value)
        {
            if (!held.ContainsKey(id))
                live.Add(id);
        }

        var summaries = await _summaries.ReadSummariesAsync(live);

        // Sorted here because timestamp text sorts by how each row was stamped. The sort is stable.
        return [.. summaries.OrderByDescending(n => n.ModifiedAt)];
    }

    public Task<int> GetNextNoteOrderAsync(string? folderId, CancellationToken cancellationToken = default) =>
        _summaries.NextOrderAsync(folderId, cancellationToken);

    public async Task<Note?> GetNoteAsync(string noteId)
    {
        var held = await _trash.HeldNoteIdsAsync();
        if (held.ContainsKey(noteId))
            return null;

        var result = await _commits.LoadAsync(noteId);
        return result.IsSuccess ? result.Value : null;
    }

    // Both writes go through the commit store so a note and its index entry commit in one transaction.
    public async Task<Result> SaveNoteAsync(Note note)
    {
        try
        {
            var result = await _commits.PutAsync(note);
            // A held note is the only refusal. Success must not be reported for it.
            return result.Outcome == NoteCommitOutcome.Applied
                ? Result.Success()
                : Result.Failure($"Note {note.NoteId} is in the trash and cannot be written to.");
        }
        catch (Exception ex)
        {
            return Result.Failure($"Failed to save note {note.NoteId}.", ex);
        }
    }

    public async Task<Result> DeleteNoteAsync(string noteId)
    {
        try
        {
            // A held note is the only refusal. This matches SaveNoteAsync.
            var deleted = await _commits.DeleteAsync(noteId);
            return deleted
                ? Result.Success()
                : Result.Failure($"Note {noteId} is in the trash and cannot be deleted.");
        }
        catch (Exception ex)
        {
            return Result.Failure($"Failed to delete note {noteId}.", ex);
        }
    }
}
