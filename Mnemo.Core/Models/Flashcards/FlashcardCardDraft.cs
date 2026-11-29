using Mnemo.Core.Models;

namespace Mnemo.Core.Models.Flashcards;

/// <summary>The service assigns the id and timestamps.</summary>
/// <param name="Schedule">Set only by an import. Null makes a new card due now.</param>
public sealed record FlashcardCardDraft(
    string DeckId,
    FlashcardType Type,
    string Front,
    string Back,
    IReadOnlyList<string> Tags,
    IReadOnlyList<FlashcardAttachment> Attachments,
    FlashcardSourceInfo? SourceInfo = null,
    IReadOnlyList<Block>? FrontBlocks = null,
    IReadOnlyList<Block>? BackBlocks = null,
    FlashcardImportedSchedule? Schedule = null,
    FlashcardCardState State = FlashcardCardState.Active);
