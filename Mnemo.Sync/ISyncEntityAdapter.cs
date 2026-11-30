namespace Mnemo.Sync;

/// <summary>One live entity as the adapter sees it now.</summary>
/// <param name="Id">Entity id within the adapter's kind.</param>
/// <param name="Body">
/// Canonical JSON projection with local-only fields left out. Two reads of an unchanged entity must
/// give identical text, and an entity written from a record must read back as that record's body.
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

/// <param name="Status">What happened.</param>
/// <param name="StoredBody">The projection read back after the write, null when the entity is now deleted.</param>
public sealed record SyncApplyResult(SyncApplyStatus Status, string? StoredBody = null)
{
    /// <summary>
    /// The adapter could not store the body as given and stored <see cref="StoredBody"/> instead, for
    /// example a folder move that would close a loop. The engine sends the stored body as a local
    /// edit, so the other devices end up with it too.
    /// </summary>
    public bool Corrected { get; init; }
}

/// <summary>Inputs of a three-way merge of two live versions.</summary>
/// <param name="BaseBody">The nearest common ancestor, null when none is known.</param>
public sealed record SyncMergeInput(
    string EntityId,
    string? BaseBody,
    string LocalBody,
    string LocalHlc,
    string RemoteBody,
    string RemoteHlc)
{
    /// <summary>
    /// Older common ancestors than <see cref="BaseBody"/>, newest first. A part of an entity that one
    /// side still holds as it was in any of them is unchanged on that side.
    /// </summary>
    public IReadOnlyList<string> OlderBaseBodies { get; init; } = Array.Empty<string>();
}

/// <summary>
/// Owns one kind of entity: reads it out of the local stores and writes remote versions back
/// through them. Adapters hold the knowledge of the local stores, the engine holds none.
/// </summary>
public interface ISyncEntityAdapter
{
    string Kind { get; }

    /// <summary>Schema version this build understands. Newer records are parked, never guessed at.</summary>
    int SchemaVersion { get; }

    /// <summary>Apply order across kinds, parents before children.</summary>
    int Tier { get; }

    /// <summary>
    /// Order of remote deletes across kinds, lowest first. Children go first by default; a kind whose
    /// delete takes its children along, such as a deck going to the trash with its cards, goes first.
    /// </summary>
    int DeleteTier => -Tier;

    /// <summary>Every live entity of the kind. Deleted ones are found by their absence.</summary>
    Task<IReadOnlyList<SyncEntity>> ScanAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Writes a remote version, or deletes the entity when <paramref name="body"/> is null. It is a
    /// compare-and-swap: when the entity's current projection is not <paramref name="expectedLocalBody"/>
    /// (null meaning the entity must be absent) nothing is written and the result is Stale, so a
    /// user edit made since the last scan is never overwritten.
    /// </summary>
    Task<SyncApplyResult> ApplyAsync(string entityId, string? body, string? expectedLocalBody, CancellationToken cancellationToken);

    /// <summary>
    /// Merges two concurrent versions. It must be a pure function that gives the same result with
    /// the two sides swapped, so every device that merges the same pair reaches the same body.
    /// </summary>
    string Merge(SyncMergeInput input);

    /// <summary>
    /// False for an entity that disappeared only because something it belongs to was deleted, such
    /// as a card in a deleted deck. The bulk-delete guard counts only deletes the user made directly.
    /// The entity is already gone, so the adapter gets the last projection it synced to find its parent.
    /// </summary>
    bool CountsAsDirectDelete(string entityId, string? lastKnownBody) => true;
}
