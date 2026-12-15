namespace Mnemo.Sync;

/// <summary>An earlier version of an entity. A record carries it so another device can merge against it.</summary>
public sealed record SyncAncestor(Dictionary<string, long> Vv, string Body);

/// <summary>One version of one entity as it travels between devices.</summary>
/// <param name="Kind">Entity kind. It names the adapter that owns it.</param>
/// <param name="EntityId">Id of the entity within its kind.</param>
/// <param name="Hlc">Stamp of this version. It only breaks ties between concurrent edits.</param>
/// <param name="Vv">The edits this version contains. See <see cref="VersionVector"/>.</param>
/// <param name="SchemaVersion">Schema version of <paramref name="Body"/> for this kind.</param>
/// <param name="Deleted">True for a tombstone. A tombstone has no body.</param>
/// <param name="Body">Canonical JSON of the entity without fields that stay on one device, such as a revision
/// counter.</param>
/// <param name="BaseVv">The version this one was made from on the writing device, if there was one.</param>
/// <param name="BaseBody">
/// Body of that version. A device that meets a concurrent edit often never held the common ancestor. It can merge
/// against this one.
/// </param>
/// <param name="OlderBases">
/// Versions before the base and the heads it merged, newest first. After two quick edits on each of two devices no
/// single base is part of both sides but one further back is.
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

/// <summary>All records one device wrote in one sync run. They are stored as one remote object.</summary>
public sealed record SyncChangeset(string DeviceId, long Seq, List<SyncRecord> Records);

/// <summary>
/// Everything one device held at the end of a run. A device that is far behind can start from it and skip the
/// changesets it covers. Those are the changesets of each device up to <paramref name="Cursors"/> and its own up to
/// <paramref name="OwnSeq"/>.
/// </summary>
/// <param name="Format">Raised when the layout changes. A reader skips a format it does not know.</param>
/// <param name="Records">The heads of every entity and every record still waiting to apply.</param>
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
