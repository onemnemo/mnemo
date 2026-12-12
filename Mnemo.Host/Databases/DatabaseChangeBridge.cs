using Mnemo.Host.Events;
using Mnemo.Infrastructure.Services.Databases.Persistence;

namespace Mnemo.Host.Databases;

/// <summary>Forwards committed database writes onto the app-events channel as library-changed for the databases scope.</summary>
public sealed class DatabaseChangeBridge : IDisposable
{
    private readonly IDatabaseStore _store;
    private readonly LibraryChangeNotifier _library;

    public DatabaseChangeBridge(IDatabaseStore store, IAppEventPublisher events, TimeSpan? window = null)
    {
        _store = store;
        _library = new LibraryChangeNotifier(events, "databases", window);
        _store.Committed += OnCommitted;
    }

    private void OnCommitted(object? sender, DatabaseCommit commit) => _library.SignalDatabase(commit.DatabaseId, commit.Origin);

    public void Dispose()
    {
        _store.Committed -= OnCommitted;
        _library.Dispose();
    }
}
