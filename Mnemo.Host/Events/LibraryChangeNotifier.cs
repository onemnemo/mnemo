namespace Mnemo.Host.Events;

/// <summary>
/// Publishes library-changed for one scope. Writes close together become one notice that lists every writer.
/// </summary>
public sealed class LibraryChangeNotifier : IDisposable
{
    /// <summary>SSE event name. The web app has the same name in <c>EventType.LibraryChanged</c>.</summary>
    public const string EventName = "library-changed";

    public static readonly TimeSpan DefaultWindow = TimeSpan.FromMilliseconds(250);

    private readonly IAppEventPublisher _events;
    private readonly string _scope;
    private readonly TimeSpan _window;
    private readonly object _gate = new();
    private Timer? _timer;
    private bool _pending;
    private readonly HashSet<string> _origins = new(StringComparer.Ordinal);
    private bool _unknown;
    private bool _disposed;

    public LibraryChangeNotifier(IAppEventPublisher events, string scope, TimeSpan? window = null)
    {
        _events = events;
        _scope = scope;
        _window = window ?? DefaultWindow;
    }

    /// <summary>Records a write. Cheap and non-blocking; safe to call from the writing thread.</summary>
    public void Signal(string? origin)
    {
        lock (_gate)
        {
            if (_disposed)
                return;

            if (origin is null)
                _unknown = true;
            else
                _origins.Add(origin);

            if (_pending)
                return;

            _pending = true;
            _timer = new Timer(_ => Flush(), null, _window, Timeout.InfiniteTimeSpan);
        }
    }

    private void Flush()
    {
        string[] origins;
        bool unknown;
        lock (_gate)
        {
            if (!_pending || _disposed)
                return;

            origins = [.. _origins];
            unknown = _unknown;
            _origins.Clear();
            _unknown = false;
            _pending = false;
            _timer?.Dispose();
            _timer = null;
        }

        _events.Publish(new AppEvent(EventName, new { scope = _scope, origins, unknown }));
    }

    public void Dispose()
    {
        lock (_gate)
        {
            _disposed = true;
            _timer?.Dispose();
            _timer = null;
        }
    }
}
