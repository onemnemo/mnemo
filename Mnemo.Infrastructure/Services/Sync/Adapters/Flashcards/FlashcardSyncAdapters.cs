using Mnemo.Core.Services;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>Builds the adapters that together sync a flashcard collection.</summary>
public static class FlashcardSyncAdapters
{
    /// <summary>One adapter for each flashcard kind. Remote deletes go through <paramref name="trash"/>.</summary>
    public static IReadOnlyList<ISyncEntityAdapter> Create(IFlashcardStore store, ITrashService trash)
    {
        var adapters = FlashcardSyncTables.All
            .Select(spec => (ISyncEntityAdapter)new FlashcardRowSyncAdapter(spec, store, trash))
            .ToList();
        adapters.Add(new FlashcardReviewDaySyncAdapter(store));
        return adapters;
    }
}
