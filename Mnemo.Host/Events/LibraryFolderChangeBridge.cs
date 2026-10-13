using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Host.Events;

/// <summary>Forwards committed writes to the shared folder tree as a folded library-changed with the scope "library".</summary>
public sealed class LibraryFolderChangeBridge : IDisposable
{
    public const string Scope = "library";

    private readonly LibraryStore _store;
    private readonly IChangeOriginAccessor? _origin;
    private readonly LibraryChangeNotifier _notifier;

    public LibraryFolderChangeBridge(LibraryStore store, IAppEventPublisher events, IChangeOriginAccessor? origin = null, TimeSpan? window = null)
    {
        _store = store;
        _origin = origin;
        _notifier = new LibraryChangeNotifier(events, Scope, window);
        _store.Committed += OnCommitted;
    }

    private void OnCommitted() => _notifier.Signal(_origin?.Current);

    public void Dispose()
    {
        _store.Committed -= OnCommitted;
        _notifier.Dispose();
    }
}
