using Mnemo.Core.Services;
using Mnemo.Host.Updates;

namespace Mnemo.Host.Inbox;

/// <summary>
/// Writes run in order on a background chain so a stage change never waits on the database.
/// A clear is never written before its Ready. Only a change of state writes.
/// </summary>
public sealed class UpdateInboxRecorder(IInboxService inbox, ILoggerService logger)
{
    private readonly object _gate = new();
    private Task _writes = Task.CompletedTask;
    private string? _offered;
    private string? _failed;

    /// <param name="automatic">A failed background check stays out of the inbox.</param>
    public void OnStage(UpdateStage previous, UpdateStage stage, string? error, string version, bool automatic)
    {
        var steps = new List<Func<Task>>();

        switch (stage)
        {
            case UpdateStage.Failed when _failed != error && !(error == UpdateErrorCodes.CheckFailed && automatic):
                _failed = error;
                steps.Add(() => InboxSources.UpdateFailedAsync(inbox, logger, error));
                break;
            case UpdateStage.Ready:
                _offered = null;
                steps.Add(() => InboxSources.UpdateResolvedAsync(inbox, logger, InboxKinds.UpdateAvailable));
                steps.Add(() => InboxSources.UpdateOfferedAsync(inbox, logger, InboxKinds.UpdateReady, version, InboxKinds.RestartAction));
                break;
            case UpdateStage.Available when _offered != version:
                _offered = version;
                steps.Add(() => InboxSources.UpdateOfferedAsync(inbox, logger, InboxKinds.UpdateAvailable, version, InboxKinds.OpenUpdatesAction));
                break;
            case UpdateStage.UpToDate when _offered is not null:
                _offered = null;
                steps.Add(() => InboxSources.UpdateResolvedAsync(inbox, logger, InboxKinds.UpdateAvailable));
                break;
        }

        if ((stage is UpdateStage.Ready or UpdateStage.Available or UpdateStage.UpToDate) && _failed is not null and not UpdateErrorCodes.ApplyFailed)
        {
            _failed = null;
            steps.Add(() => InboxSources.UpdateResolvedAsync(inbox, logger, InboxKinds.UpdateFailed));
        }

        if (previous == UpdateStage.Ready && stage != UpdateStage.Ready)
            steps.Add(() => InboxSources.UpdateResolvedAsync(inbox, logger, InboxKinds.UpdateReady));

        Enqueue(steps);
    }

    /// <summary>Update state ends with the process, so earlier rows are stale. An unread apply failure is kept.</summary>
    public void ClearStaleRows() =>
        Enqueue(
        [
            () => InboxSources.UpdateResolvedAsync(inbox, logger, InboxKinds.UpdateReady),
            () => InboxSources.UpdateResolvedAsync(inbox, logger, InboxKinds.UpdateAvailable),
            () => InboxSources.UpdateFailedStaleAsync(inbox, logger),
        ]);

    private void Enqueue(List<Func<Task>> steps)
    {
        if (steps.Count == 0)
            return;

        lock (_gate)
            _writes = RunAsync(_writes, steps);
    }

    // Each step guards its own failure so one fault cannot break the chain.
    private static async Task RunAsync(Task previous, List<Func<Task>> steps)
    {
        await previous.ConfigureAwait(false);
        foreach (var step in steps)
            await step().ConfigureAwait(false);
    }
}
