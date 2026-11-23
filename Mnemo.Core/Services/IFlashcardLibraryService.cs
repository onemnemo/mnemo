using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

/// <summary>
/// Library-level operations for the flashcard home: folders and deck headers/summaries.
/// Deck listings return counts only, never the full card list.
/// </summary>
public interface IFlashcardLibraryService
{
    Task<IReadOnlyList<FlashcardFolder>> ListFoldersAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<FlashcardDeckSummary>> ListDecksAsync(CancellationToken cancellationToken = default);

    /// <summary>The deck headers alone, without the counts and due numbers a summary computes.</summary>
    async Task<IReadOnlyList<FlashcardDeckHeader>> ListDeckHeadersAsync(CancellationToken cancellationToken = default) =>
        (await ListDecksAsync(cancellationToken).ConfigureAwait(false)).Select(d => d.Header).ToList();

    /// <summary>The first card of each deck that has one, for the library's tiles. One read for every deck.</summary>
    Task<IReadOnlyList<FlashcardDeckCover>> ListDeckCoversAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<FlashcardDeckCover>>([]);

    Task<FlashcardDeckSummary?> GetDeckAsync(string deckId, CancellationToken cancellationToken = default);

    Task SaveFolderAsync(FlashcardFolder folder, CancellationToken cancellationToken = default);
    Task<FlashcardDeckHeader> CreateDeckAsync(string name, string? folderId = null, string? presetId = null, CancellationToken cancellationToken = default);
    Task SaveDeckAsync(FlashcardDeckHeader deck, CancellationToken cancellationToken = default);

    Task MoveDeckAsync(string deckId, string? folderId, int sortOrder, CancellationToken cancellationToken = default);

    Task<bool> DeleteDeckAsync(string deckId, CancellationToken cancellationToken = default);
}
