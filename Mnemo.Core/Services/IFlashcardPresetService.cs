using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

public interface IFlashcardPresetService
{
    Task<IReadOnlyList<FlashcardPreset>> ListPresetsAsync(CancellationToken cancellationToken = default);
    Task<FlashcardPreset?> GetPresetAsync(string presetId, CancellationToken cancellationToken = default);

    Task<FlashcardPreset> GetOrCreateStandardAsync(CancellationToken cancellationToken = default);

    Task<FlashcardPreset> SavePresetAsync(FlashcardPreset preset, CancellationToken cancellationToken = default);
    Task AssignDeckPresetAsync(string deckId, string presetId, CancellationToken cancellationToken = default);

    Task<int> CountDecksUsingAsync(string presetId, CancellationToken cancellationToken = default);

    /// <summary>Deletes a preset. Returns false and changes nothing if any deck still references it.</summary>
    Task<bool> DeletePresetAsync(string presetId, CancellationToken cancellationToken = default);
}
