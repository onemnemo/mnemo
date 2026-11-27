using Mnemo.Core.Services;
using Mnemo.Host.Updates;

namespace Mnemo.Host.Inbox;

/// <summary>
/// Keeps an offered, waiting or failed update in the inbox after its toast is gone, and lets go of it
/// when it is not there any more. The writes run in order behind each other and off the caller, so a
/// stage change never holds on the database and a Ready followed by a clear cannot land the wrong way
/// round. Only a change of state writes.
/// </summary>
public sealed class UpdateInboxRecorder(IInboxService inbox, ILoggerService logger)
{
    private readonly object _gate = new();
    private Task _writes = Task.CompletedTask;
    private string? _offered;
    private string? _failed;

    /// <param name="previous">The stage the update was in before this change.</param>
    /// <param name="stage">The stage it is in now.</param>
    /// <param name="error">The error code that goes with a failed stage.</param>
    /// <param name="version">The version on offer.</param>
    /// <param name="automatic">Whether the failed check was a background one, which stays out of the inbox.</param>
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

    /// <summary>Neither update state outlives the process, so a row left by an earlier run is stale. An apply failure nobody has read stays.</summary>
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

    // Every step guards its own failure, so a step never faults the chain.
    private static async Task RunAsync(Task previous, List<Func<Task>> steps)
    {
        await previous.ConfigureAwait(false);
        foreach (var step in steps)
            await step().ConfigureAwait(false);
    }
}
