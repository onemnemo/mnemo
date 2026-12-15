using Mnemo.Sync;

namespace Mnemo.Sync.Engine;

/// <summary>Collects the kinds and entities the stores report as changed until a run takes them.</summary>
public sealed class SyncHints : ISyncChangeHints
{
    /// <summary>Above this many ids the whole kind is read. That is cheaper than a long list of ids.</summary>
    public const int MaxIdsPerKind = 1000;

    private readonly object _lock = new();

    // Each id keeps the sequence of its latest hint. A discard can then tell the hint of an apply from a later edit.
    private readonly Dictionary<string, Dictionary<string, long>?> _kinds = new(StringComparer.Ordinal);
    private long _sequence;

    public bool Any
    {
        get
        {
            lock (_lock)
                return _kinds.Count > 0;
        }
    }

    /// <summary>The sequence of the latest hint. A run reads it once its applies are done and passes it to <see cref="Discard"/>.</summary>
    public long Sequence
    {
        get
        {
            lock (_lock)
                return _sequence;
        }
    }

    /// <summary>Raised after every hint on the thread that wrote, outside the lock.</summary>
    public event Action? Hinted;

    public void Changed(string kind, string? entityId = null)
    {
        lock (_lock)
            Add(kind, entityId is null ? null : new[] { entityId });
        Hinted?.Invoke();
    }

    /// <summary>Forgets everything. For a sync that was just switched on and reads everything anyway.</summary>
    public void Clear()
    {
        lock (_lock)
            _kinds.Clear();
    }

    /// <summary>Everything hinted since the last take. A null set means the whole kind.</summary>
    public IReadOnlyDictionary<string, IReadOnlySet<string>?> Take()
    {
        lock (_lock)
        {
            var taken = _kinds.ToDictionary(
                k => k.Key,
                k => k.Value is null ? null : (IReadOnlySet<string>)k.Value.Keys.ToHashSet(StringComparer.Ordinal),
                StringComparer.Ordinal);
            _kinds.Clear();
            return taken;
        }
    }

    /// <summary>Puts hints back after a failed run.</summary>
    public void Restore(IReadOnlyDictionary<string, IReadOnlySet<string>?> hints)
    {
        lock (_lock)
        {
            foreach (var (kind, ids) in hints)
                Add(kind, ids);
        }
    }

    /// <summary>
    /// Drops the hints for entities the run itself wrote. Applying remote edits then does not start another run. An id
    /// hinted after <paramref name="upTo"/> is a later edit and stays. A hint for a whole kind stays too and costs
    /// one scan that finds nothing.
    /// </summary>
    public void Discard(string kind, IEnumerable<string> entityIds, long upTo)
    {
        lock (_lock)
        {
            if (!_kinds.TryGetValue(kind, out var known) || known is null)
                return;
            foreach (var id in entityIds)
            {
                if (known.TryGetValue(id, out var stamp) && stamp <= upTo)
                    known.Remove(id);
            }
            if (known.Count == 0)
                _kinds.Remove(kind);
        }
    }

    private void Add(string kind, IEnumerable<string>? ids)
    {
        var stamp = ++_sequence;
        if (ids is null)
        {
            _kinds[kind] = null;
            return;
        }
        if (_kinds.TryGetValue(kind, out var known) && known is null)
            return;
        known ??= new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var id in ids)
            known[id] = stamp;
        _kinds[kind] = known.Count > MaxIdsPerKind ? null : known;
    }
}
