using System.Text.Json.Serialization;
using Mnemo.Sync;

namespace Mnemo.Sync.State;

/// <summary>
/// What this device knows about one entity. The heads are the newest records seen, none of them an
/// ancestor of another. One head is the usual case. Several heads are concurrent edits, and the
/// entity's value is then worked out from the whole set, so every device that holds the same
/// records holds the same value.
/// </summary>
public sealed class EntityState
{
    public string Kind { get; set; } = "";

    public string Id { get; set; } = "";

    public List<SyncRecord> Heads { get; set; } = new();

    /// <summary>The body last written to or read from the local store, null when the entity is deleted.</summary>
    public string? Body { get; set; }

    public bool Deleted { get; set; }

    /// <summary>Hash of <see cref="Body"/>, used to tell a local edit from the echo of an applied record.</summary>
    public string Hash { get; set; } = "";
}

/// <summary>A sealed changeset waiting for upload. The bytes are fixed so a retry writes the same object.</summary>
public sealed class OutboxItem
{
    public long Seq { get; set; }

    public byte[] Bytes { get; set; } = Array.Empty<byte>();

    public string Hash { get; set; } = "";

    /// <summary>Assets the changeset's records name, uploaded before the changeset itself.</summary>
    public List<string> Blobs { get; set; } = new();
}

/// <summary>An asset to download, with its retry schedule.</summary>
public sealed class WantedBlob
{
    public int Attempts { get; set; }

    /// <summary>Unix milliseconds before which the asset is not tried again.</summary>
    public long NextTryMs { get; set; }
}

/// <summary>What this device knows of another device's snapshots, so none is read twice.</summary>
public sealed class PeerSnapshot
{
    /// <summary>Number of that device's progress object read last.</summary>
    public long N { get; set; }

    /// <summary>How far that device had read this device's changesets, as that progress object said.</summary>
    public long? CursorOfThisDevice { get; set; }

    /// <summary>Number of that device's snapshot this device took in last.</summary>
    public long JoinedN { get; set; }
}

/// <summary>This device's snapshots and what it knows of the others'.</summary>
public sealed class SnapshotProgress
{
    /// <summary>Number of this device's newest snapshot, 0 before the first.</summary>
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

    /// <summary>Highest library header version seen, so a store cannot roll the keys back.</summary>
    public int PinnedLibraryVersion { get; set; }

    /// <summary>Per remote device, the last changeset fetched and saved.</summary>
    public Dictionary<string, long> Cursors { get; set; } = new();

    /// <summary>Devices whose changesets failed authentication, with the reason. The others keep syncing.</summary>
    public Dictionary<string, string> Quarantined { get; set; } = new();

    public Dictionary<string, EntityState> Entities { get; set; } = new();

    public List<OutboxItem> Outbox { get; set; } = new();

    /// <summary>Fetched records not applied yet: waiting on a parent, or from a newer schema.</summary>
    public List<SyncRecord> Pending { get; set; } = new();

    /// <summary>
    /// Set before an adapter write and cleared once the state records it. A crash in between leaves
    /// the marker behind, and the next run checks that entity before it scans for local edits.
    /// </summary>
    public string? Applying { get; set; }

    /// <summary>Hash of the body the pending write was going to leave in the store.</summary>
    public string? ApplyingHash { get; set; }

    /// <summary>Entity keys to read again on the next run whatever it scans, because an apply found them changed.</summary>
    public HashSet<string> RescanIds { get; set; } = new(StringComparer.Ordinal);

    /// <summary>Assets that applied records name and this device does not hold yet.</summary>
    public Dictionary<string, WantedBlob> WantedBlobs { get; set; } = new(StringComparer.Ordinal);

    /// <summary>Assets known to be on the remote.</summary>
    public HashSet<string> UploadedBlobs { get; set; } = new(StringComparer.Ordinal);

    /// <summary>Assets named by synced records that still have to be uploaded.</summary>
    public HashSet<string> UnsentBlobs { get; set; } = new(StringComparer.Ordinal);

    public SnapshotProgress Snapshots { get; set; } = new();

    /// <summary>True once every live entity's asset names have been checked, which happens once.</summary>
    public bool BlobSeedDone { get; set; }

    /// <summary>Asset names whose wanted, uploaded or unsent entry changed since the last save.</summary>
    [JsonIgnore]
    public HashSet<string> DirtyBlobs { get; } = new(StringComparer.Ordinal);

    /// <summary>Entities changed since the last save, so a store writes rows instead of the whole state.</summary>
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

/// <summary>Saves the engine state. A save is atomic: a reader sees the whole old state or the whole new one.</summary>
public interface ISyncStateStore
{
    Task<SyncState?> LoadAsync(CancellationToken cancellationToken);

    Task SaveAsync(SyncState state, CancellationToken cancellationToken);
}

/// <summary>Keeps the state as serialized text, so each load is a copy and nothing is shared by reference.</summary>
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
