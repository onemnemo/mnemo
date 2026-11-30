using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Sync.Merge;

namespace Mnemo.Infrastructure.Services.Sync.Adapters;

/// <summary>Syncs the folder tree notes, decks and mind maps share. Folders apply before items so an item finds its folder.</summary>
public sealed class NoteFolderSyncAdapter : ISyncEntityAdapter
{
    public const string KindName = "note-folder";

    private readonly INoteFolderService _folders;
    private readonly ITrashService _trash;

    public NoteFolderSyncAdapter(INoteFolderService folders, ITrashService trash)
    {
        _folders = folders;
        _trash = trash;
    }

    public string Kind => KindName;

    public int SchemaVersion => 1;

    public int Tier => 5;

    public async Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken)
    {
        var folders = await _folders.GetAllFoldersAsync().ConfigureAwait(false);
        return folders
            .Select(f => new SyncEntity(f.FolderId, Project(f)))
            .OrderBy(e => e.Id, StringComparer.Ordinal)
            .ToList();
    }

    public async Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken)
    {
        var existing = await _folders.GetFolderAsync(entityId).ConfigureAwait(false);
        if ((existing is null ? null : Project(existing)) != expectedLocalBody)
            return new SyncApplyResult(SyncApplyStatus.Stale);

        if (body is null)
        {
            if (existing is not null)
                await _trash.DeleteAsync(new[] { new TrashDeleteRequest(LibraryFolderTrashSource.TrashKind, entityId) }, cancellationToken).ConfigureAwait(false);
            return new SyncApplyResult(SyncApplyStatus.Applied);
        }

        var folder = Read(body);
        folder.FolderId = entityId;
        if (folder.ParentId is { } parentId && await _folders.GetFolderAsync(parentId).ConfigureAwait(false) is null)
            return new SyncApplyResult(SyncApplyStatus.MissingDependency);

        // Two devices that each moved one folder into the other leave a loop. The move that arrives
        // second keeps the folder where it is, and the engine sends that placement on, so every
        // device ends with the same tree.
        var corrected = false;
        if (folder.ParentId is { } target && await WouldLoopAsync(entityId, target).ConfigureAwait(false))
        {
            folder.ParentId = existing?.ParentId;
            corrected = true;
        }

        // The store refuses a folder the trash holds. Only then is the trash read. Restoring the
        // folder's trash entry also brings back what was deleted with it: an edit beat the delete, and
        // bringing too much back is the side that loses nothing.
        var saved = await _folders.SaveFolderAsync(folder).ConfigureAwait(false);
        if (!saved.IsSuccess)
        {
            if (existing is not null
                || !await SyncTrashRevival.RestoreOwnAsync(_trash, LibraryFolderTrashSource.TrashKind, entityId, cancellationToken).ConfigureAwait(false)
                || !(await _folders.SaveFolderAsync(folder).ConfigureAwait(false)).IsSuccess)
                return new SyncApplyResult(SyncApplyStatus.Stale);
        }

        var stored = await _folders.GetFolderAsync(entityId).ConfigureAwait(false);
        return new SyncApplyResult(SyncApplyStatus.Applied, stored is null ? null : Project(stored)) { Corrected = corrected };
    }

    private async Task<bool> WouldLoopAsync(string folderId, string parentId)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (var at = parentId; at is not null && seen.Add(at);)
        {
            if (at == folderId)
                return true;
            at = (await _folders.GetFolderAsync(at).ConfigureAwait(false))?.ParentId;
        }
        return false;
    }

    public string Merge(SyncMergeInput input) =>
        JsonMerge.MergeObject(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc);

    private static string Project(NoteFolder folder) =>
        JsonMerge.Canonical((JsonObject)JsonSerializer.SerializeToNode(folder, NoteSyncAdapter.Json)!);

    private static NoteFolder Read(string body) =>
        JsonSerializer.Deserialize<NoteFolder>(body, NoteSyncAdapter.Json) ?? throw new InvalidOperationException("A synced folder body was empty.");
}
