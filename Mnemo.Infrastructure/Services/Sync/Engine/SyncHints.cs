using Mnemo.Core.Services.Sync;

namespace Mnemo.Infrastructure.Services.Sync.Engine;

/// <summary>Collects which kinds and entities store events say changed, until a run takes them.</summary>
public sealed class SyncHints : ISyncChangeHints
{
    /// <summary>Past this many ids a kind is read whole, which is cheaper than a long id list.</summary>
    public const int MaxIdsPerKind = 1000;

    private readonly object _lock = new();

    // Each id keeps the sequence of its latest hint, so a discard can tell an apply's echo from a later edit.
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

    /// <summary>Raised after every hint, outside the lock, on the thread that wrote.</summary>
    public event Action? Hinted;

    public void Changed(string kind, string? entityId = null)
    {
        lock (_lock)
            Add(kind, entityId is null ? null : new[] { entityId });
        Hinted?.Invoke();
    }

    /// <summary>Forgets everything, for a sync that is switched on and reads everything anyway.</summary>
    public void Clear()
    {
        lock (_lock)
            _kinds.Clear();
    }

    /// <summary>Everything hinted since the last take, a null set meaning the whole kind.</summary>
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

    /// <summary>Puts hints back, for a run that failed before it could scan them.</summary>
    public void Restore(IReadOnlyDictionary<string, IReadOnlySet<string>?> hints)
    {
        lock (_lock)
        {
            foreach (var (kind, ids) in hints)
                Add(kind, ids);
        }
    }

    /// <summary>
    /// Drops the hints for entities a run itself wrote, so applying remote edits does not start
    /// another run. An id hinted after <paramref name="upTo"/> is a later edit and stays, and so does
    /// a whole-kind hint: it costs one scan that finds nothing to send.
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
