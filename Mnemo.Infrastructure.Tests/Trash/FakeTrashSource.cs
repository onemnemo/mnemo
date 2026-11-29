using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Tests.Trash;

internal sealed class FakeTrashSource : ITrashSource
{
    private readonly Dictionary<string, FakeItem> _live = new(StringComparer.Ordinal);
    private readonly Dictionary<string, FakeItem> _held = new(StringComparer.Ordinal);

    public FakeTrashSource(string kind) => Kind = kind;

    public string Kind { get; }

    public bool SupportsBulkCapture { get; set; }

    public int PrepareManyCalls { get; private set; }

    public int CaptureManyCalls { get; private set; }

    public List<string> Purged { get; } = [];

    public List<string> Released { get; } = [];

    public Exception? CaptureFailure { get; set; }

    public bool CaptureCommits { get; set; }

    public HashSet<string> VanishBeforeCapture { get; } = new(StringComparer.Ordinal);

    public Exception? RestoreFailure { get; set; }

    public bool RestoreCommits { get; set; }

    public TrashRestoreOutcome RestoreOutcome { get; set; } = TrashRestoreOutcome.Restored;

    public string? RestoreDestinationId { get; set; }

    public string? RestoreDestinationName { get; set; }

    public Exception? PurgeFailure { get; set; }

    public bool PurgeCommits { get; set; }

    public IReadOnlyList<string>? PurgeBlockers { get; set; }

    public Exception? HoldsFailure { get; set; }

    public Exception? HeldEntryIdsFailure { get; set; }

    public FakeTrashSource AddLive(string itemId, string title, string? origin = null, int containedCount = 0)
    {
        _live[itemId] = new FakeItem(itemId, title, origin, containedCount);
        return this;
    }

    public FakeTrashSource MarkHeld(string itemId, string entryId)
    {
        if (_live.Remove(itemId, out var item))
            _held[entryId] = item;
        return this;
    }

    public bool IsLive(string itemId) => _live.ContainsKey(itemId);

    public int HeldCount => _held.Count;

    public Task<TrashSnapshot?> PrepareAsync(string itemId, CancellationToken cancellationToken = default) =>
        Task.FromResult(_live.TryGetValue(itemId, out var item) ? item.ToSnapshot() : null);

    public async Task<IReadOnlyDictionary<string, TrashSnapshot>> PrepareManyAsync(
        IReadOnlyCollection<string> itemIds,
        CancellationToken cancellationToken = default)
    {
        PrepareManyCalls++;
        var prepared = new Dictionary<string, TrashSnapshot>(StringComparer.Ordinal);
        foreach (var itemId in itemIds)
        {
            if (await PrepareAsync(itemId, cancellationToken) is { } snapshot)
                prepared[itemId] = snapshot;
        }

        return prepared;
    }

    public Task<TrashSnapshot?> CaptureAsync(string itemId, string entryId, CancellationToken cancellationToken = default)
    {
        if (_held.TryGetValue(entryId, out var already))
            return Task.FromResult<TrashSnapshot?>(already.ToSnapshot());

        if (VanishBeforeCapture.Contains(itemId) || !_live.TryGetValue(itemId, out var item))
            return Task.FromResult<TrashSnapshot?>(null);

        if (CaptureFailure is not null)
        {
            if (CaptureCommits)
            {
                _live.Remove(itemId);
                _held[entryId] = item;
            }

            throw CaptureFailure;
        }

        _live.Remove(itemId);
        _held[entryId] = item;
        return Task.FromResult<TrashSnapshot?>(item.ToSnapshot());
    }

    public async Task<IReadOnlyDictionary<string, TrashSnapshot>> CaptureManyAsync(
        IReadOnlyDictionary<string, string> entryIdsByItem,
        CancellationToken cancellationToken = default)
    {
        CaptureManyCalls++;
        var captured = new Dictionary<string, TrashSnapshot>(StringComparer.Ordinal);
        foreach (var (itemId, entryId) in entryIdsByItem)
        {
            if (await CaptureAsync(itemId, entryId, cancellationToken) is { } snapshot)
                captured[itemId] = snapshot;
        }

        return captured;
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
        {
            if (RestoreCommits)
            {
                _held.Remove(entryId);
                _live[item.Id] = item;
            }

            throw RestoreFailure;
        }

        _held.Remove(entryId);
        _live[item.Id] = item;
        return Task.FromResult(new TrashRestore(
            outcome,
            target?.ContainerId ?? RestoreDestinationId,
            RestoreDestinationName));
    }

    public Task<TrashPurge> PurgeAsync(string entryId, CancellationToken cancellationToken = default)
    {
        if (!_held.TryGetValue(entryId, out var item))
            return Task.FromResult(TrashPurge.Done());

        if (PurgeBlockers is { Count: > 0 } blockers)
            return Task.FromResult(TrashPurge.Blocked(blockers));

        if (PurgeFailure is not null)
        {
            if (PurgeCommits)
            {
                _held.Remove(entryId);
                Purged.Add(item.Id);
            }

            throw PurgeFailure;
        }

        _held.Remove(entryId);
        Purged.Add(item.Id);
        return Task.FromResult(TrashPurge.Done());
    }

    public Task<bool> HoldsAsync(string entryId, CancellationToken cancellationToken = default)
    {
        if (HoldsFailure is not null)
            throw HoldsFailure;
        return Task.FromResult(_held.ContainsKey(entryId));
    }

    public Task<IReadOnlyCollection<string>> HeldEntryIdsAsync(CancellationToken cancellationToken = default)
    {
        if (HeldEntryIdsFailure is not null)
            throw HeldEntryIdsFailure;
        return Task.FromResult<IReadOnlyCollection<string>>(_held.Keys.ToList());
    }

    public Task ReleaseAsync(IReadOnlyCollection<string> entryIds, CancellationToken cancellationToken = default)
    {
        foreach (var entryId in entryIds)
        {
            Released.Add(entryId);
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
