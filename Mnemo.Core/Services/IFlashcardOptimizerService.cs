using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

public interface IFlashcardOptimizerService
{
    /// <summary>Returns null when no preset has that id.</summary>
    Task<FlashcardWeightOptimization?> OptimizePresetAsync(string presetId, CancellationToken cancellationToken = default);
}
