using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Notes.Trash;
using Mnemo.Sync.Merge;

namespace Mnemo.Infrastructure.Services.Sync.Adapters;

/// <summary>
/// Syncs notes. A note travels as its stored row without the sid, version, modified time and
/// derived folder path: the sid is minted on the device that stores the note, so two devices can
/// never disagree about it, and the version counts local body revisions. A remote delete goes to
/// the local trash, so a note removed on another device can still be recovered here.
/// </summary>
public sealed class NoteSyncAdapter : ISyncPartialScanAdapter
{
    public const string KindName = "note";

    internal static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    private static readonly string[] LocalOnly = { "sid", "ver", "modifiedAt", "folderPath" };

    private const string IndexKey = "notes_index";

    private readonly INoteService _notes;
    private readonly INoteFolderService _folders;
    private readonly ITrashService _trash;
    private readonly IStorageProvider _storage;
    private readonly INoteTrashStore _held;
    private readonly INoteCommitStore _commits;

    /// <param name="storage">The store the note service keeps its index in.</param>
    /// <param name="held">The note service's trash store, which says which notes are held.</param>
    /// <param name="commits">Writes a note only if nobody edited it since it was read.</param>
    public NoteSyncAdapter(INoteService notes, INoteFolderService folders, ITrashService trash, IStorageProvider storage, INoteTrashStore held, INoteCommitStore commits)
    {
        _notes = notes;
        _folders = folders;
        _trash = trash;
        _storage = storage;
        _held = held;
        _commits = commits;
    }

    public string Kind => KindName;

    public int SchemaVersion => 1;

    public int Tier => 20;

    public Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken) =>
        ReadAsync(null, cancellationToken);

    public Task<IReadOnlyList<SyncEntity>> ScanAsync(IReadOnlySet<string> entityIds, CancellationToken cancellationToken) =>
        ReadAsync(entityIds, cancellationToken);

    /// <summary>
    /// Both scans read the library the way the note list does: the index says what exists and the
    /// trash says what is hidden. A partial scan that asked each note on its own could see a note
    /// the index has lost, and the two scans would then take turns deleting and restoring it.
    /// </summary>
    private async Task<IReadOnlyList<SyncEntity>> ReadAsync(IReadOnlySet<string>? only, CancellationToken cancellationToken)
    {
        if (only is { Count: 0 })
            return Array.Empty<SyncEntity>();
        var index = await _storage.LoadAsync<List<string>>(IndexKey).ConfigureAwait(false);
        ThrowIfUnreadable(index, IndexKey);
        if (index.IsSuccess && index.Value is null)
            throw new InvalidOperationException("The list of notes could not be read.");
        if (!index.IsSuccess || index.Value is null)
            return Array.Empty<SyncEntity>();
        var held = await _held.HeldNoteIdsAsync(cancellationToken).ConfigureAwait(false);

        var found = new List<SyncEntity>();
        foreach (var id in index.Value.Distinct(StringComparer.Ordinal))
        {
            if ((only is not null && !only.Contains(id)) || held.ContainsKey(id))
                continue;
            cancellationToken.ThrowIfCancellationRequested();
            // Read through the note store. A note kept as block rows has no blocks under its own key.
            var note = await _commits.LoadAsync(id, cancellationToken).ConfigureAwait(false);
            ThrowIfUnreadable(note, $"note_{id}");
            if (note.IsSuccess && note.Value is { } value)
                found.Add(new SyncEntity(value.NoteId, Project(value)));
        }
        return found.OrderBy(e => e.Id, StringComparer.Ordinal).ToList();
    }

    /// <summary>A note the scan leaves out is sent as deleted, so a store that could not answer fails the scan.</summary>
    private static void ThrowIfUnreadable(Result result, string key)
    {
        if (!result.IsSuccess && result.Exception is not null)
            throw new InvalidOperationException($"Could not read '{key}'.", result.Exception);
    }

    public async Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken)
    {
        var existing = await _notes.GetNoteAsync(entityId).ConfigureAwait(false);
        if ((existing is null ? null : Project(existing)) != expectedLocalBody)
            return new SyncApplyResult(SyncApplyStatus.Stale);

        if (body is null)
        {
            if (existing is not null)
                await _trash.DeleteAsync(new[] { new TrashDeleteRequest(NoteTrashSource.TrashKind, entityId, Alone: true) }, cancellationToken).ConfigureAwait(false);
            return new SyncApplyResult(SyncApplyStatus.Applied);
        }

        var note = Read(body);
        note.NoteId = entityId;
        if (note.FolderId is { } folderId && await _folders.GetFolderAsync(folderId).ConfigureAwait(false) is null)
            return new SyncApplyResult(SyncApplyStatus.MissingDependency);

        // The store refuses a note the trash holds. Only then is the trash read, so a new note costs
        // nothing extra.
        if (!await PutAsync(note, existing, cancellationToken).ConfigureAwait(false))
        {
            if (existing is not null
                || !(await _held.HeldNoteIdsAsync(cancellationToken).ConfigureAwait(false)).ContainsKey(entityId)
                || !(await SyncTrashRevival.RestoreOwnAsync(_trash, NoteTrashSource.TrashKind, entityId, cancellationToken).ConfigureAwait(false)
                    // A sub-page deleted here with the page above it comes back on its own.
                    || await _held.ReleaseNoteAsync(entityId, cancellationToken).ConfigureAwait(false)))
                return new SyncApplyResult(SyncApplyStatus.Stale);
            existing = await _notes.GetNoteAsync(entityId).ConfigureAwait(false);
            if (existing is null || !await PutAsync(note, existing, cancellationToken).ConfigureAwait(false))
                return new SyncApplyResult(SyncApplyStatus.Stale);
        }

        var stored = await _notes.GetNoteAsync(entityId).ConfigureAwait(false);
        return new SyncApplyResult(SyncApplyStatus.Applied, stored is null ? null : Project(stored));
    }

    private async Task<bool> PutAsync(Note note, Note? existing, CancellationToken cancellationToken)
    {
        if (existing is not null)
        {
            // Identity and counters stay with the stored row, the store advances the version.
            note.Sid = existing.Sid;
            note.Ver = existing.Ver;
            note.CreatedAt = existing.CreatedAt;
            KeepBlockSids(existing.Blocks, note.Blocks);
        }
        // The check in ApplyAsync and this write are apart, so the write checks the version again.
        var put = await _commits.PutIfUnchangedAsync(note, existing?.Ver ?? 0, cancellationToken).ConfigureAwait(false);
        return put.Outcome == NoteCommitOutcome.Applied;
    }

    public string Merge(SyncMergeInput input)
    {
        var merged = JsonMerge.MergeBlockDocument(
            input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc,
            olderBases: input.OlderBaseBodies);
        var node = (JsonObject)JsonNode.Parse(merged)!;
        MarkConflictCopies(node["blocks"] as JsonArray);
        return Project(Read(node.ToJsonString()));
    }

    /// <summary>The block meta key that marks a copy kept because two devices edited the same text.</summary>
    public const string ConflictMetaKey = "syncConflict";

    // The engine flags a kept copy with a top-level field the block model has no place for, so the
    // flag moves into the block's meta, where it is stored and reaches the editor.
    private static void MarkConflictCopies(JsonArray? blocks)
    {
        if (blocks is null)
            return;
        foreach (var block in blocks.OfType<JsonObject>())
        {
            if (block["conflict"] is JsonValue flag && flag.TryGetValue<bool>(out var isCopy) && isCopy)
            {
                if (block["meta"] is not JsonObject meta)
                    block["meta"] = meta = new JsonObject();
                meta[ConflictMetaKey] = true;
            }
            block.Remove("conflict");
            MarkConflictCopies(block["children"] as JsonArray);
        }
    }

    // The editor renumbers every block's order on each save, so one insert would otherwise clash with
    // any concurrent edit further down. Position in the array is the order.
    private static void Renumber(List<Block>? blocks)
    {
        if (blocks is null)
            return;
        for (var i = 0; i < blocks.Count; i++)
        {
            blocks[i].Order = i;
            Renumber(blocks[i].Children);
        }
    }

    internal static string Project(Note note)
    {
        var node = (JsonObject)JsonSerializer.SerializeToNode(note, Json)!;
        foreach (var key in LocalOnly)
            node.Remove(key);
        StripBlockSids(node["blocks"] as JsonArray);
        return JsonMerge.Canonical(node);
    }

    // Block sids are minted by the device that stores the block, like the note sid.
    private static void StripBlockSids(JsonArray? blocks)
    {
        if (blocks is null)
            return;
        foreach (var block in blocks.OfType<JsonObject>())
        {
            block.Remove("sid");
            block.Remove("order");
            StripBlockSids(block["children"] as JsonArray);
        }
    }

    private static void KeepBlockSids(List<Block>? stored, List<Block>? incoming)
    {
        if (stored is null || incoming is null)
            return;
        var sids = new Dictionary<string, string>(StringComparer.Ordinal);
        void Collect(IEnumerable<Block> blocks)
        {
            foreach (var block in blocks)
            {
                if (block.Sid.Length > 0)
                    sids[block.Id] = block.Sid;
                if (block.Children is { } children)
                    Collect(children);
            }
        }
        void Assign(IEnumerable<Block> blocks)
        {
            foreach (var block in blocks)
            {
                if (sids.TryGetValue(block.Id, out var sid))
                    block.Sid = sid;
                if (block.Children is { } children)
                    Assign(children);
            }
        }
        Collect(stored);
        Assign(incoming);
    }

    internal static Note Read(string body) =>
        Ordered(JsonSerializer.Deserialize<Note>(body, Json) ?? throw new InvalidOperationException("A synced note body was empty."));

    private static Note Ordered(Note note)
    {
        Renumber(note.Blocks);
        return note;
    }
}
