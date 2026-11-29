using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;

namespace Mnemo.Host.Tests.Trash;

internal sealed class FakeHostTrashSource : ITrashSource
{
    private readonly Dictionary<string, FakeItem> _live = new(StringComparer.Ordinal);
    private readonly Dictionary<string, FakeItem> _held = new(StringComparer.Ordinal);

    public FakeHostTrashSource(string kind) => Kind = kind;

    public string Kind { get; }

    public TrashRestoreOutcome RestoreOutcome { get; set; } = TrashRestoreOutcome.Restored;

    public IReadOnlyList<string>? PurgeBlockers { get; set; }

    public Exception? RestoreFailure { get; set; }

    public Exception? HoldsFailure { get; set; }

    public FakeHostTrashSource AddLive(string itemId, string title, string? origin = null, int containedCount = 0)
    {
        _live[itemId] = new FakeItem(itemId, title, origin, containedCount);
        return this;
    }

    public bool IsLive(string itemId) => _live.ContainsKey(itemId);

    public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
        Task.FromResult(_live.TryGetValue(itemId, out var item) ? item.ToSnapshot() : null);

    public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default)
    {
        if (_held.TryGetValue(entryId, out var already))
            return Task.FromResult<TrashSnapshot?>(already.ToSnapshot());

        if (!_live.Remove(itemId, out var item))
            return Task.FromResult<TrashSnapshot?>(null);

        _held[entryId] = item;
        return Task.FromResult<TrashSnapshot?>(item.ToSnapshot());
    }

    public Task<TrashRestore> RestoreAsync(
        string entryId,
        TrashRestoreTarget? target = null,
        CancellationToken cancellationToken = default)
    {
        if (!_held.TryGetValue(entryId, out var item))
            return Task.FromResult(new TrashRestore(TrashRestoreOutcome.Missing));

        var outcome = target is not null ? TrashRestoreOutcome.Restored : RestoreOutcome;
        if (outcome is TrashRestoreOutcome.DestinationRequired or TrashRestoreOutcome.BlockedByContainer)
            return Task.FromResult(new TrashRestore(outcome));

        if (RestoreFailure is not null)
            throw RestoreFailure;

        _held.Remove(entryId);
        _live[item.Id] = item;
        return Task.FromResult(new TrashRestore(outcome, target?.ContainerId));
    }

    public Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default)
    {
        if (!_held.TryGetValue(entryId, out _))
            return Task.FromResult(TrashPurge.Done());

        if (PurgeBlockers is { Count: > 0 } blockers)
            return Task.FromResult(TrashPurge.Blocked(blockers));

        _held.Remove(entryId);
        return Task.FromResult(TrashPurge.Done());
    }

    public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default)
    {
        if (HoldsFailure is not null)
            throw HoldsFailure;
        return Task.FromResult(_held.ContainsKey(entryId));
    }

    public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyCollection<string>>(_held.Keys.ToList());

    public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default)
    {
        foreach (var entryId in entryIds)
        {
            if (_held.Remove(entryId, out var item))
                _live[item.Id] = item;
        }

        return Task.CompletedTask;
    }

    private sealed record FakeItem(string Id, string Title, string? Origin, int ContainedCount)
    {
        public TrashSnapshot ToSnapshot() => new(Title, Origin, ContainedCount);
    }
}
