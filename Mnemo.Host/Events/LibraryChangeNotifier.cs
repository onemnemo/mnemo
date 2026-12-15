using System.Text.Json.Serialization;

namespace Mnemo.Host.Events;

/// <summary>Payload of library-changed. <see cref="DatabaseIds"/> is left out when the writes may have touched any database.</summary>
public sealed record LibraryChangeNotice(
    string Scope,
    IReadOnlyList<string> Origins,
    bool Unknown,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<string>? DatabaseIds);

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
    private readonly HashSet<string> _databases = new(StringComparer.Ordinal);
    private bool _anyDatabase;
    private bool _disposed;

    public LibraryChangeNotifier(IAppEventPublisher events, string scope, TimeSpan? window = null)
    {
        _events = events;
        _scope = scope;
        _window = window ?? DefaultWindow;
    }

    /// <summary>Records a write. Does not block the writing thread.</summary>
    public void Signal(string? origin) => Record(origin, databaseId: null);

    /// <summary>
    /// Records a write to one database. A null id means any of them. The notice names the databases that changed.
    /// </summary>
    public void SignalDatabase(string? databaseId, string? origin) => Record(origin, databaseId);

    private void Record(string? origin, string? databaseId)
    {
        lock (_gate)
        {
            if (_disposed)
                return;

            if (databaseId is null)
                _anyDatabase = true;
            else
                _databases.Add(databaseId);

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
        string[]? databases;
        lock (_gate)
        {
            if (!_pending || _disposed)
                return;

            origins = [.. _origins];
            unknown = _unknown;
            databases = _anyDatabase ? null : [.. _databases];
            _origins.Clear();
            _unknown = false;
            _databases.Clear();
            _anyDatabase = false;
            _pending = false;
            _timer?.Dispose();
            _timer = null;
        }

        _events.Publish(new AppEvent(EventName, new LibraryChangeNotice(_scope, origins, unknown, databases)));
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
