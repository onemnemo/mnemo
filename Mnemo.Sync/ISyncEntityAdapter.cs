namespace Mnemo.Sync;

/// <summary>One live entity as the adapter sees it now.</summary>
/// <param name="Id">Entity id within the kind of the adapter.</param>
/// <param name="Body">
/// Canonical JSON without the fields that stay on this device. Two reads of an unchanged entity must give identical
/// text. An entity written from a record must read back as the body of that record.
/// </param>
public sealed record SyncEntity(string Id, string Body);

public enum SyncApplyStatus
{
    Applied,

    /// <summary>A parent the entity needs is not here yet. The engine retries on a later run.</summary>
    MissingDependency,

    /// <summary>The entity changed locally after the engine scanned it. The next run picks the edit up first.</summary>
    Stale,
}

/// <param name="StoredBody">The body read back after the write. Null when the entity is now deleted.</param>
public sealed record SyncApplyResult(SyncApplyStatus Status, string? StoredBody = null)
{
    /// <summary>
    /// The adapter could not store the body as given and stored <see cref="StoredBody"/> instead, for example for a
    /// folder move that would close a loop. The engine sends the stored body as a local edit so the other devices get
    /// it too.
    /// </summary>
    public bool Corrected { get; init; }
}

/// <summary>Inputs of a three-way merge of two live versions.</summary>
/// <param name="BaseBody">The nearest common ancestor. Null when none is known.</param>
public sealed record SyncMergeInput(
    string EntityId,
    string? BaseBody,
    string LocalBody,
    string LocalHlc,
    string RemoteBody,
    string RemoteHlc)
{
    /// <summary>
    /// Common ancestors older than <see cref="BaseBody"/>, newest first. A part of an entity that one side still
    /// holds as it was in any of them is unchanged on that side.
    /// </summary>
    public IReadOnlyList<string> OlderBaseBodies { get; init; } = Array.Empty<string>();
}

/// <summary>
/// Owns one kind of entity. It reads the entities from the local stores and writes remote versions back. The engine
/// knows nothing about those stores.
/// </summary>
public interface ISyncEntityAdapter
{
    string Kind { get; }

    /// <summary>The schema version this build understands. Newer records wait and are not applied.</summary>
    int SchemaVersion { get; }

    /// <summary>Apply order across kinds. Parents have a lower tier than their children.</summary>
    int Tier { get; }

    /// <summary>
    /// Order of remote deletes across kinds, lowest first. Children go first by default. A kind whose delete takes
    /// its children along goes before them, such as a deck that goes to the trash with its cards.
    /// </summary>
    int DeleteTier => -Tier;

    /// <summary>Every live entity of the kind. Deleted ones are found by their absence.</summary>
    Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Writes a remote version. Deletes the entity when <paramref name="body"/> is null. The current body must equal
    /// <paramref name="expectedLocalBody"/>. Null there means there is no such entity. Otherwise nothing is written
    /// and the result is Stale. The comparison must be part of the write to not overwrite an edit the user makes at
    /// the same time.
    /// </summary>
    Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken);

    /// <summary>
    /// Merges two concurrent versions. It must be a pure function and give the same result with the two sides
    /// swapped. Otherwise two devices that merge the same pair end up different.
    /// </summary>
    string Merge(SyncMergeInput input);

    /// <summary>
    /// False for an entity that is gone only because its parent was deleted, such as a card in a deleted deck. The
    /// mass delete check counts only deletes the user made directly. The entity is already gone and the adapter finds
    /// the parent in the last body it synced.
    /// </summary>
    bool CountsAsDirectDelete(string entityId, string? lastKnownBody) => true;
}
