using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;

namespace Mnemo.Infrastructure.Services.Notes.Persistence;

/// <summary>A held note keeps its index entry because the asset sweep reads the index to find files in use.</summary>
public interface INoteTrashStore
{
    Task<IReadOnlyDictionary<string, string>> HeldNoteIdsAsync(CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<string, string>> HeldFolderIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Null when the note is not live.</summary>
    Task<TrashSnapshot?> PrepareNoteAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Holds the note and the pages shown under it with the same entry. The snapshot counts those pages.
    /// </summary>
    Task<TrashSnapshot?> CaptureNoteAsync(string noteId, string entryId, bool withSubPages = true, CancellationToken cancellationToken = default);

    /// <summary>
    /// The entry that holds the note. It can be its own or that of a page or folder above it. Null when the note is
    /// not held.
    /// </summary>
    Task<string?> FindNoteEntryAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>Brings one note back out of the entry of a page above it. The rest of the entry stays held. False when no page entry holds it.</summary>
    Task<bool> ReleaseNoteAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>Brings back every note of the entry. Roots them when their folder is gone.</summary>
    Task<TrashRestore> RestoreNoteAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Also removes its index entry and commit mark.</summary>
    Task PurgeNoteAsync(string entryId, CancellationToken cancellationToken = default);

    Task<bool> NoteHoldsAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Only entries that hold notes and no folder.</summary>
    Task<IReadOnlyCollection<string>> HeldNoteEntryIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Clears the marks without emitting restore copy.</summary>
    Task ReleaseNotesAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default);
}
