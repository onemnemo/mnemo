using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

public interface IFlashcardCardService
{
    Task<FlashcardCardPage> ListCardsAsync(FlashcardCardQuery query, CancellationToken cancellationToken = default);

    /// <summary>
    /// The tags used by the cards of a deck. Without a deck, the tags of all cards. Each is listed once.
    /// </summary>
    Task<IReadOnlyList<string>> ListTagsAsync(string? deckId, CancellationToken cancellationToken = default);

    Task<Flashcard?> GetCardAsync(string cardId, CancellationToken cancellationToken = default);

    Task<Flashcard> CreateCardAsync(FlashcardCardDraft draft, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Flashcard>> CreateCardsAsync(string deckId, IReadOnlyList<FlashcardCardDraft> drafts, CancellationToken cancellationToken = default);
    Task UpdateCardAsync(Flashcard card, CancellationToken cancellationToken = default);

    Task DeleteCardsAsync(IReadOnlyList<string> cardIds, CancellationToken cancellationToken = default);
    Task MoveCardsAsync(IReadOnlyList<string> cardIds, string targetDeckId, CancellationToken cancellationToken = default);
    Task SetSuspendedAsync(IReadOnlyList<string> cardIds, bool suspended, CancellationToken cancellationToken = default);
    Task SetFlaggedAsync(IReadOnlyList<string> cardIds, bool flagged, CancellationToken cancellationToken = default);
    Task AddTagAsync(IReadOnlyList<string> cardIds, string tag, CancellationToken cancellationToken = default);

    /// <summary>Suspended cards are excluded unless the scope asks for them.</summary>
    Task<IReadOnlyList<Flashcard>> SearchAsync(string query, FlashcardSearchScope scope, CancellationToken cancellationToken = default);

    const int MaxAttachmentsPerSide = 3;
}
