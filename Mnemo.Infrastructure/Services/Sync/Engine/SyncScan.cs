namespace Mnemo.Infrastructure.Services.Sync.Engine;

public enum SyncScanMode
{
    /// <summary>Every adapter is scanned for local edits.</summary>
    Full,

    /// <summary>Only the kinds named in the request are scanned.</summary>
    Hinted,

    /// <summary>Nothing is scanned. The run only fetches, applies and uploads what is already sealed.</summary>
    None,
}

/// <summary>How much of the local data a run reads to look for edits.</summary>
/// <param name="Ids">For a hinted kind listed here, only these entities are read; other hinted kinds are read whole.</param>
public sealed record SyncScan(
    SyncScanMode Mode,
    IReadOnlySet<string>? Kinds = null,
    IReadOnlyDictionary<string, IReadOnlySet<string>>? Ids = null)
{
    public static SyncScan Full { get; } = new(SyncScanMode.Full);

    public static SyncScan None { get; } = new(SyncScanMode.None);

    /// <summary>Whole kinds.</summary>
    public static SyncScan Hinted(IEnumerable<string> kinds) =>
        new(SyncScanMode.Hinted, kinds.ToHashSet(StringComparer.Ordinal));

    /// <summary>Kinds with the entity ids to read, a null set meaning the whole kind.</summary>
    public static SyncScan Hinted(IReadOnlyDictionary<string, IReadOnlySet<string>?> hints) =>
        new(
            SyncScanMode.Hinted,
            hints.Keys.ToHashSet(StringComparer.Ordinal),
            hints.Where(h => h.Value is not null).ToDictionary(h => h.Key, h => h.Value!, StringComparer.Ordinal));

    /// <summary>A short form for the sync log, such as <c>hinted(note:1, setting:all)</c>.</summary>
    public string Describe() => Mode switch
    {
        SyncScanMode.Full => "full",
        SyncScanMode.None => "none",
        _ => "hinted(" + string.Join(", ", (Kinds ?? new HashSet<string>()).Order(StringComparer.Ordinal)
            .Select(k => IdsFor(k) is { } ids ? $"{k}:{ids.Count}" : $"{k}:all")) + ")",
    };

    public bool Includes(string kind) =>
        Mode == SyncScanMode.Full || (Mode == SyncScanMode.Hinted && (Kinds?.Contains(kind) ?? false));

    /// <summary>The entity ids to read for <paramref name="kind"/>, or null to read the whole kind.</summary>
    public IReadOnlySet<string>? IdsFor(string kind) =>
        Mode == SyncScanMode.Hinted && Ids is not null && Ids.TryGetValue(kind, out var ids) ? ids : null;
}
