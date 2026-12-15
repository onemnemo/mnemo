namespace Mnemo.Host.Sync;

internal enum SyncLockResult
{
    Acquired,

    /// <summary>Another process holds the lock.</summary>
    Held,

    /// <summary>
    /// The lock file cannot be opened at all. This is a setup fault and does not mean another instance runs.
    /// </summary>
    Denied,
}

/// <summary>
/// Keeps sync to one process per profile. A development host may run beside the installed app on one profile. Two
/// engines on one state file would both upload the same outbox. The lock file is held open for the life of the
/// process. The system releases it on any exit.
/// </summary>
internal sealed class SyncProcessLock : IDisposable
{
    private readonly FileStream _handle;

    private SyncProcessLock(FileStream handle)
    {
        _handle = handle;
    }

    public static SyncLockResult TryAcquire(string syncDirectory, out SyncProcessLock? acquired)
    {
        acquired = null;
        try
        {
            Directory.CreateDirectory(syncDirectory);
            acquired = new SyncProcessLock(new FileStream(
                Path.Combine(syncDirectory, Mnemo.Infrastructure.Services.Sync.Setup.SyncFiles.LockFileName),
                FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1));
            return SyncLockResult.Acquired;
        }
        catch (UnauthorizedAccessException)
        {
            return SyncLockResult.Denied;
        }
        catch (IOException)
        {
            return SyncLockResult.Held;
        }
    }

    public void Dispose() => _handle.Dispose();
}
