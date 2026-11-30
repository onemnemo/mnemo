namespace Mnemo.Sync;

/// <summary>An earlier version of an entity, kept in a record so another device can merge against it.</summary>
public sealed record SyncAncestor(Dictionary<string, long> Vv, string Body);

/// <summary>
/// One version of one entity as it travels between devices. The body is the adapter's canonical
/// projection of the entity, never a local-only field such as a revision counter.
/// </summary>
/// <param name="Kind">Entity kind, the adapter that owns it.</param>
/// <param name="EntityId">Id of the entity within its kind.</param>
/// <param name="Hlc">Stamp of this version, only used to break ties between concurrent edits.</param>
/// <param name="Vv">The edits this version contains, see <see cref="VersionVector"/>.</param>
/// <param name="SchemaVersion">Schema version of <paramref name="Body"/> for this kind.</param>
/// <param name="Deleted">True for a tombstone, whose body is null.</param>
/// <param name="Body">Canonical JSON of the entity, null for a tombstone.</param>
/// <param name="BaseVv">The version this one was made from on the writing device, when there was one.</param>
/// <param name="BaseBody">
/// Body of that version. A device that meets a concurrent edit has often never held the common
/// ancestor, and the writer's own previous version is a real ancestor it can merge against.
/// </param>
/// <param name="OlderBases">
/// Earlier versions than the base, newest first: the versions before it and the heads it merged.
/// Two quick edits on each of two devices leave no single base that both sides contain, and a
/// longer chain gives the merge one that they do.
/// </param>
public sealed record SyncRecord(
    string Kind,
    string EntityId,
    string Hlc,
    Dictionary<string, long> Vv,
    int SchemaVersion,
    bool Deleted,
    string? Body,
    Dictionary<string, long>? BaseVv = null,
    string? BaseBody = null,
    List<SyncAncestor>? OlderBases = null);

/// <summary>All records one device wrote in one sync run, stored as one remote object.</summary>
public sealed record SyncChangeset(string DeviceId, long Seq, List<SyncRecord> Records);

/// <summary>
/// Everything one device held at the end of a run, so a device that is far behind can start from it
/// instead of reading every changeset. It covers each device's changesets up to <paramref name="Cursors"/>,
/// and its own up to <paramref name="OwnSeq"/>.
/// </summary>
/// <param name="Format">Raised when the layout changes. A reader skips a format it does not know.</param>
/// <param name="Records">Every entity's heads and every record still waiting to apply.</param>
public sealed record SyncSnapshot(
    int Format,
    string DeviceId,
    long N,
    Dictionary<string, long> Cursors,
    long OwnSeq,
    List<SyncRecord> Records)
{
    public const int CurrentFormat = 1;
}
