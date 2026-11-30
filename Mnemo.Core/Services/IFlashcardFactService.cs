using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

public interface IFlashcardFactService
{
    Task<IReadOnlyList<FlashcardCardType>> ListCardTypesAsync(CancellationToken cancellationToken = default);
    Task<FlashcardCardType?> GetCardTypeAsync(string typeId, CancellationToken cancellationToken = default);

    /// <summary>Rebuilds every fact that uses the type. A template edit reaches existing cards.</summary>
    Task<FlashcardCardType> SaveCardTypeAsync(FlashcardCardType type, CancellationToken cancellationToken = default);

    Task<FlashcardCardTypePreflight> PreviewCardTypeSaveAsync(
        FlashcardCardType type, CancellationToken cancellationToken = default);

    /// <summary>Refuses while material still uses the type. Never removes a built-in.</summary>
    Task<bool> DeleteCardTypeAsync(string typeId, CancellationToken cancellationToken = default);

    Task<int> CountFactsUsingTypeAsync(string typeId, CancellationToken cancellationToken = default);

    Task<FlashcardFact?> GetFactAsync(string factId, CancellationToken cancellationToken = default);

    Task<FlashcardFact?> GetFactForCardAsync(string cardId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Per field id, the text another device wrote into that field at the same time as this one. The
    /// newer edit was kept, and this is the other, waiting for someone to pick between them.
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> GetSyncConflictsAsync(string factId, CancellationToken cancellationToken = default);

    /// <summary>Drops the mark on one field. False when there was none.</summary>
    Task<bool> ClearSyncConflictAsync(string factId, string fieldId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Saves one fact. A sync mark goes when the save changes that field or writes the other version
    /// into it.
    /// </summary>
    Task<FlashcardFactSaved> SaveFactAsync(FlashcardFactDraft draft, CancellationToken cancellationToken = default);

    /// <summary>A draft that would make no cards fails the whole call.</summary>
    Task<IReadOnlyList<FlashcardFactSaved>> SaveFactsAsync(
        IReadOnlyList<FlashcardFactDraft> drafts, CancellationToken cancellationToken = default);
    Task DeleteFactsAsync(IReadOnlyList<string> factIds, CancellationToken cancellationToken = default);
}
