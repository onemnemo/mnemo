namespace Mnemo.Core.Services.Sync;

/// <summary>How two version vectors relate.</summary>
public enum VersionOrder
{
    Equal,

    /// <summary>The first vector is an ancestor of the second.</summary>
    Before,

    /// <summary>The first vector descends from the second.</summary>
    After,

    /// <summary>Each side has edits the other has not seen.</summary>
    Concurrent,
}

/// <summary>
/// Per-entity version vectors: device id to the number of edits that device made to the entity.
/// A vector says exactly which edits a version contains, which a single base stamp cannot.
/// </summary>
public static class VersionVector
{
    public static VersionOrder Compare(IReadOnlyDictionary<string, long> a, IReadOnlyDictionary<string, long> b)
    {
        var aAhead = false;
        var bAhead = false;
        foreach (var (device, count) in a)
        {
            if (count > Get(b, device))
                aAhead = true;
        }
        foreach (var (device, count) in b)
        {
            if (count > Get(a, device))
                bAhead = true;
        }
        return (aAhead, bAhead) switch
        {
            (false, false) => VersionOrder.Equal,
            (true, false) => VersionOrder.After,
            (false, true) => VersionOrder.Before,
            _ => VersionOrder.Concurrent,
        };
    }

    public static Dictionary<string, long> Join(IReadOnlyDictionary<string, long> a, IReadOnlyDictionary<string, long> b)
    {
        var joined = new Dictionary<string, long>(a, StringComparer.Ordinal);
        foreach (var (device, count) in b)
        {
            if (count > Get(joined, device))
                joined[device] = count;
        }
        return joined;
    }

    public static Dictionary<string, long> Increment(IReadOnlyDictionary<string, long> vector, string deviceId)
    {
        var next = new Dictionary<string, long>(vector, StringComparer.Ordinal);
        next[deviceId] = Get(vector, deviceId) + 1;
        return next;
    }

    /// <summary>True when <paramref name="ancestor"/> is equal to or an ancestor of both sides.</summary>
    public static bool IsCommonAncestor(
        IReadOnlyDictionary<string, long> ancestor,
        IReadOnlyDictionary<string, long> a,
        IReadOnlyDictionary<string, long> b) =>
        Compare(ancestor, a) is VersionOrder.Equal or VersionOrder.Before
        && Compare(ancestor, b) is VersionOrder.Equal or VersionOrder.Before;

    public static long Total(IReadOnlyDictionary<string, long> vector) => vector.Values.Sum();

    private static long Get(IReadOnlyDictionary<string, long> vector, string device) =>
        vector.TryGetValue(device, out var count) ? count : 0;
}
