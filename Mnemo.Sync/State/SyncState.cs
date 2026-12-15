using System.Text.Json.Serialization;
using Mnemo.Sync;

namespace Mnemo.Sync.State;

/// <summary>
/// What this device knows about one entity. The heads are the newest records seen. None of them is an ancestor of
/// another. There is usually one. Several heads are concurrent edits and the value of the entity is worked out from
/// all of them. Devices with the same records hold the same value.
/// </summary>
public sealed class EntityState
{
    public string Kind { get; set; } = "";

    public string Id { get; set; } = "";

    public List<SyncRecord> Heads { get; set; } = new();

    /// <summary>The body last written to or read from the local store. Null when the entity is deleted.</summary>
    public string? Body { get; set; }

    public bool Deleted { get; set; }

    /// <summary>Hash of <see cref="Body"/>. It tells a local edit from a record that was just applied.</summary>
    public string Hash { get; set; } = "";
}

/// <summary>A sealed changeset waiting for upload. The bytes are fixed so a retry writes the same object.</summary>
public sealed class OutboxItem
{
    public long Seq { get; set; }

    public byte[] Bytes { get; set; } = Array.Empty<byte>();

    public string Hash { get; set; } = "";

    /// <summary>Assets the records in the changeset name. They are uploaded before the changeset.</summary>
    public List<string> Blobs { get; set; } = new();
}

/// <summary>An asset to download and when to try again.</summary>
public sealed class WantedBlob
{
    public int Attempts { get; set; }

    /// <summary>Unix milliseconds before which the asset is not tried again.</summary>
    public long NextTryMs { get; set; }
}

/// <summary>What this device knows of the snapshots of another device. Used to never read one twice.</summary>
public sealed class PeerSnapshot
{
    /// <summary>Number of that device's progress object read last.</summary>
    public long N { get; set; }

    /// <summary>How far that device had read the changesets of this one when it wrote the progress object.</summary>
    public long? CursorOfThisDevice { get; set; }

    /// <summary>Number of that device's snapshot this device took in last.</summary>
    public long JoinedN { get; set; }
}

/// <summary>This device's snapshots and what it knows of the others'.</summary>
public sealed class SnapshotProgress
{
    /// <summary>Number of the newest snapshot of this device. 0 before the first.</summary>
    public long N { get; set; }

    /// <summary>The last changeset of its own that newest snapshot covers.</summary>
    public long OwnSeq { get; set; }

    /// <summary>Unix milliseconds when it was written.</summary>
    public long AtMs { get; set; }

    /// <summary>Changesets written and read since it was written.</summary>
    public long Since { get; set; }

    public Dictionary<string, PeerSnapshot> Peers { get; set; } = new(StringComparer.Ordinal);
}

/// <summary>Everything the engine persists between runs.</summary>
public sealed class SyncState
{
    public string DeviceId { get; set; } = "";

    public long NextSeq { get; set; } = 1;

    public long ClockWall { get; set; }

    public int ClockCounter { get; set; }

    /// <summary>The library this device was linked to. A different one is never merged in silently.</summary>
    public string LibraryId { get; set; } = "";

    /// <summary>Highest library header version seen. A store cannot bring back older keys.</summary>
    public int PinnedLibraryVersion { get; set; }

    /// <summary>The last changeset fetched and saved for each remote device.</summary>
    public Dictionary<string, long> Cursors { get; set; } = new();

    /// <summary>Devices whose changesets failed authentication and why. The others keep syncing.</summary>
    public Dictionary<string, string> Quarantined { get; set; } = new();

    public Dictionary<string, EntityState> Entities { get; set; } = new();

    public List<OutboxItem> Outbox { get; set; } = new();

    /// <summary>Fetched records that are not applied yet. They wait for a parent or come from a newer
    /// schema.</summary>
    public List<SyncRecord> Pending { get; set; } = new();

    /// <summary>
    /// Set before an adapter write and cleared once the state records it. After a crash in between the next run
    /// checks that entity before it scans for local edits.
    /// </summary>
    public string? Applying { get; set; }

    /// <summary>Hash of the body the pending write was going to leave in the store.</summary>
    public string? ApplyingHash { get; set; }

    /// <summary>
    /// Entity keys the next run reads again in every kind of scan because an apply found them changed.
    /// </summary>
    public HashSet<string> RescanIds { get; set; } = new(StringComparer.Ordinal);

    /// <summary>Assets that applied records name and this device does not hold yet.</summary>
    public Dictionary<string, WantedBlob> WantedBlobs { get; set; } = new(StringComparer.Ordinal);

    /// <summary>Assets known to be on the remote.</summary>
    public HashSet<string> UploadedBlobs { get; set; } = new(StringComparer.Ordinal);

    /// <summary>Assets named by synced records that still have to be uploaded.</summary>
    public HashSet<string> UnsentBlobs { get; set; } = new(StringComparer.Ordinal);

    public SnapshotProgress Snapshots { get; set; } = new();

    /// <summary>True once the asset names of every live entity have been checked. That happens once.</summary>
    public bool BlobSeedDone { get; set; }

    /// <summary>Asset names whose entry changed since the last save.</summary>
    [JsonIgnore]
    public HashSet<string> DirtyBlobs { get; } = new(StringComparer.Ordinal);

    /// <summary>Entities changed since the last save. The store writes only these.</summary>
    [JsonIgnore]
    public HashSet<string> DirtyEntities { get; } = new(StringComparer.Ordinal);

    [JsonIgnore]
    public bool IsFresh => NextSeq == 1 && Entities.Count == 0;

    public void Want(string name, WantedBlob entry)
    {
        WantedBlobs[name] = entry;
        DirtyBlobs.Add(name);
    }

    public void Unwant(string name)
    {
        if (WantedBlobs.Remove(name))
            DirtyBlobs.Add(name);
    }

    public void MarkUploaded(string name)
    {
        var changed = UploadedBlobs.Add(name);
        changed |= UnsentBlobs.Remove(name);
        if (changed)
            DirtyBlobs.Add(name);
    }

    public void MarkUnsent(string name)
    {
        if (UnsentBlobs.Add(name))
            DirtyBlobs.Add(name);
    }

    public void DropUnsent(string name)
    {
        if (UnsentBlobs.Remove(name))
            DirtyBlobs.Add(name);
    }
}

/// <summary>Saves the engine state. A save is atomic. A reader sees all of the old state or all of the new.</summary>
public interface ISyncStateStore
{
    Task<SyncState?> LoadAsync(CancellationToken cancellationToken);

    Task SaveAsync(SyncState state, CancellationToken cancellationToken);
}

/// <summary>Keeps the state as text. Each load is then a copy that shares nothing.</summary>
public sealed class InMemorySyncStateStore : ISyncStateStore
{
    private string? _json;

    public Task<SyncState?> LoadAsync(CancellationToken cancellationToken) =>
        Task.FromResult(_json is null ? null : System.Text.Json.JsonSerializer.Deserialize<SyncState>(_json));

    public Task SaveAsync(SyncState state, CancellationToken cancellationToken)
    {
        _json = System.Text.Json.JsonSerializer.Serialize(state);
        state.DirtyEntities.Clear();
        state.DirtyBlobs.Clear();
        return Task.CompletedTask;
    }
}
