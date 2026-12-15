using Mnemo.Host.Events;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Host.Flashcards;

/// <summary>Forwards committed flashcard writes onto the app-events channel as library-changed.</summary>
public sealed class FlashcardChangeBridge : IDisposable
{
    private readonly IFlashcardStore _store;
    private readonly LibraryChangeNotifier _library;

    public FlashcardChangeBridge(IFlashcardStore store, IAppEventPublisher events, TimeSpan? window = null)
    {
        _store = store;
        _library = new LibraryChangeNotifier(events, "flashcards", window);
        _store.Committed += OnCommitted;
    }

    private void OnCommitted(object? sender, string? origin) => _library.Signal(origin);

    public void Dispose()
    {
        _store.Committed -= OnCommitted;
        _library.Dispose();
    }
}
