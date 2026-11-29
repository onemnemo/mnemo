namespace Mnemo.Core.Models.Flashcards;

/// <summary>Computed on read and never stored.</summary>
/// <param name="Key">Stable within the fact. Cloze cards use c plus the number and mask cards use m plus the mask id.</param>
public sealed record FlashcardGeneratedCard(
    string Key,
    string? LayoutName,
    string Front,
    string Back,
    IReadOnlyList<FlashcardAttachment> FrontMedia,
    IReadOnlyList<FlashcardAttachment> BackMedia);
