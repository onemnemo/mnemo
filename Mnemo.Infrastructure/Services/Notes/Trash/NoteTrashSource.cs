using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Notes.Trash;

/// <summary>A restored note comes back as itself rather than as a copy.</summary>
public sealed class NoteTrashSource : ITrashSource
{
    public const string TrashKind = "note";

    private readonly INoteTrashStore _store;

    public NoteTrashSource(INoteTrashStore store)
    {
        _store = store;
    }

    /// <inheritdoc />
    public string Kind => TrashKind;

    /// <inheritdoc />
    public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
        _store.PrepareNoteAsync(itemId, cancellationToken);

    /// <inheritdoc />
    public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default) =>
        _store.CaptureNoteAsync(itemId, entryId, cancellationToken: cancellationToken);

    /// <inheritdoc />
    public Task<TrashSnapshot?> CaptureAloneAsync(string itemId, string entryId, CancellationToken cancellationToken = default) =>
        _store.CaptureNoteAsync(itemId, entryId, withSubPages: false, cancellationToken);

    /// <inheritdoc />
    public Task<TrashRestore> RestoreAsync(
        string entryId,
        TrashRestoreTarget? target = null,
        CancellationToken cancellationToken = default) =>
        // Notes can sit at the library root so no target is needed.
        _store.RestoreNoteAsync(entryId, cancellationToken);

    /// <inheritdoc />
    public async Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default)
    {
        // The asset sweep frees the images and refuses to run on a corpus it could not read in full.
        await _store.PurgeNoteAsync(entryId, cancellationToken).ConfigureAwait(false);
        return TrashPurge.Done();
    }

    /// <inheritdoc />
    public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default) =>
        _store.NoteHoldsAsync(entryId, cancellationToken);

    /// <inheritdoc />
    public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default) =>
        _store.HeldNoteEntryIdsAsync(cancellationToken);

    /// <inheritdoc />
    public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default) =>
        _store.ReleaseNotesAsync(entryIds, cancellationToken);
}
