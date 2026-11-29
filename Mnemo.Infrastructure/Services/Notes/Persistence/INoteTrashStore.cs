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

    Task<TrashSnapshot?> CaptureNoteAsync(string noteId, string entryId, CancellationToken cancellationToken = default);

    /// <summary>Roots the note when its folder is gone.</summary>
    Task<TrashRestore> RestoreNoteAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Also removes its index entry and commit mark.</summary>
    Task PurgeNoteAsync(string entryId, CancellationToken cancellationToken = default);

    Task<bool> NoteHoldsAsync(string entryId, CancellationToken cancellationToken = default);

    /// <summary>Only entries that hold notes and no folder.</summary>
    Task<IReadOnlyCollection<string>> HeldNoteEntryIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>Clears the marks without emitting restore copy.</summary>
    Task ReleaseNotesAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default);
}
