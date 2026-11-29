namespace Mnemo.Core.Models.Flashcards;

/// <summary>Each layout that fires makes exactly one card.</summary>
/// <param name="Id">Changing it detaches the layout's cards from their schedules. Set it once.</param>
/// <param name="Requires">Null means the layout always fires.</param>
public sealed record FlashcardLayout(
    string Id,
    string Name,
    string Front,
    string Back,
    string? Requires = null);
