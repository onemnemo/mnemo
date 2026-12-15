using Mnemo.Core.Services;
using Mnemo.Host.Events;

namespace Mnemo.Host.Notes;

/// <summary>
/// Forwards committed note writes as note-changed. Also sends library-changed for the tree once for writes close
/// together.
/// </summary>
public sealed class NoteChangeBridge : IDisposable
{
    /// <summary>SSE event name. The web app has the same name in <c>EventType.NoteChanged</c>.</summary>
    public const string EventName = "note-changed";

    private readonly INoteCommitStore _notes;
    private readonly IAppEventPublisher _events;
    private readonly LibraryChangeNotifier _library;
    private readonly ILoggerService _logger;

    public NoteChangeBridge(INoteCommitStore notes, IAppEventPublisher events, ILoggerService logger, TimeSpan? window = null)
    {
        _notes = notes;
        _events = events;
        _logger = logger;
        _library = new LibraryChangeNotifier(events, "notes", window);
        _notes.Changed += OnChanged;
    }

    private void OnChanged(object? sender, NoteChange change)
    {
        try
        {
            if (change.NoteId is not null)
            {
                _events.Publish(new AppEvent(EventName, new
                {
                    noteId = change.NoteId,
                    ver = change.Ver,
                    kind = change.Kind.ToString().ToLowerInvariant(),
                    origin = change.Origin,
                }));
            }

            _library.Signal(change.Origin);
        }
        catch (Exception ex)
        {
            _logger.Error("Notes", "Could not publish a note change.", ex);
        }
    }

    public void Dispose()
    {
        _notes.Changed -= OnChanged;
        _library.Dispose();
    }
}
