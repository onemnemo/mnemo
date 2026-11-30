using Mnemo.Core.Services;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Library;

// The database path is for tests and defaults to the app user data mnemo.db.
public sealed class LibraryStore(ILoggerService logger, string? databasePath = null, ISyncChangeHints? hints = null)
    : SqliteFeatureStore("Library", LibrarySchema.CreateSql, foreignKeys: true, logger, databasePath)
{
    // Filled by the write in progress through HintAfterCommit; guarded by the base class's write gate.
    private readonly List<string> _pendingKinds = [];

    /// <summary>Raised on the writing flow after every committed write, inside the write gate. Handlers must be quick and must not throw.</summary>
    public event Action? Committed;

    /// <summary>Marks a whole kind as changed once the write in progress commits.</summary>
    public void HintAfterCommit(string kind)
    {
        if (hints is not null)
            _pendingKinds.Add(kind);
    }

    protected override void OnWriteEnded(bool committed, bool changed)
    {
        if (committed)
        {
            // A refused move commits having written nothing. Hinting it would start a sync run
            // that retries the same refused write, and so on every few seconds.
            if (changed)
                hints.TryChanged(NoteFolderSyncAdapter.KindName);
            foreach (var kind in _pendingKinds)
                hints.TryChanged(kind);
            try
            {
                Committed?.Invoke();
            }
            catch (Exception ex)
            {
                Logger.Error("Library", "A folder change handler failed.", ex);
            }
        }

        _pendingKinds.Clear();
    }
}
