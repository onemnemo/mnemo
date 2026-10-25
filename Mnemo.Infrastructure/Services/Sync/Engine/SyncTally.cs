using System.Diagnostics;
using System.Globalization;
using System.Text;

namespace Mnemo.Infrastructure.Services.Sync.Engine;

/// <summary>Counts, time and bytes per named step, for the sync log. Safe to add to from several threads.</summary>
public sealed class SyncTally
{
    private readonly object _lock = new();
    private readonly Dictionary<string, Entry> _entries = new(StringComparer.Ordinal);
    private readonly List<string> _order = new();

    private sealed class Entry
    {
        public int Count;
        public TimeSpan Time;
        public long Bytes;
    }

    public void Add(string name, TimeSpan time, long bytes = 0)
    {
        lock (_lock)
        {
            if (!_entries.TryGetValue(name, out var entry))
            {
                _entries[name] = entry = new Entry();
                _order.Add(name);
            }
            entry.Count++;
            entry.Time += time;
            entry.Bytes += bytes;
        }
    }

    public void AddAll(SyncTally other)
    {
        foreach (var (name, count, time, bytes) in other.Snapshot())
        {
            lock (_lock)
            {
                if (!_entries.TryGetValue(name, out var entry))
                {
                    _entries[name] = entry = new Entry();
                    _order.Add(name);
                }
                entry.Count += count;
                entry.Time += time;
                entry.Bytes += bytes;
            }
        }
    }

    public async Task<T> TimeAsync<T>(string name, Func<Task<T>> body)
    {
        var watch = Stopwatch.StartNew();
        try
        {
            return await body().ConfigureAwait(false);
        }
        finally
        {
            Add(name, watch.Elapsed);
        }
    }

    public async Task TimeAsync(string name, Func<Task> body)
    {
        var watch = Stopwatch.StartNew();
        try
        {
            await body().ConfigureAwait(false);
        }
        finally
        {
            Add(name, watch.Elapsed);
        }
    }

    public int Count(string name)
    {
        lock (_lock)
            return _entries.TryGetValue(name, out var entry) ? entry.Count : 0;
    }

    /// <summary>The count over every name that starts with <paramref name="prefix"/>.</summary>
    public int CountStarting(string prefix)
    {
        lock (_lock)
            return _entries.Where(e => e.Key.StartsWith(prefix, StringComparison.Ordinal)).Sum(e => e.Value.Count);
    }

    public TimeSpan TimeStarting(string prefix)
    {
        lock (_lock)
            return _entries.Where(e => e.Key.StartsWith(prefix, StringComparison.Ordinal)).Aggregate(TimeSpan.Zero, (sum, e) => sum + e.Value.Time);
    }

    public IReadOnlyList<(string Name, int Count, TimeSpan Time, long Bytes)> Snapshot()
    {
        lock (_lock)
            return _order.Select(n => (n, _entries[n].Count, _entries[n].Time, _entries[n].Bytes)).ToList();
    }

    /// <summary>One line such as <c>changes.list 2x 240ms, files.create 1x 130ms 1.2KB</c>, or "none".</summary>
    public override string ToString()
    {
        var items = Snapshot();
        if (items.Count == 0)
            return "none";
        var text = new StringBuilder();
        foreach (var (name, count, time, bytes) in items)
        {
            if (text.Length > 0)
                text.Append(", ");
            text.Append(CultureInfo.InvariantCulture, $"{name} {count}x {time.TotalMilliseconds:0}ms");
            if (bytes > 0)
                text.Append(CultureInfo.InvariantCulture, $" {bytes}B");
        }
        return text.ToString();
    }
}
