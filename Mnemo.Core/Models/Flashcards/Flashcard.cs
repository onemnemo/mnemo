using Mnemo.Core.Models;

namespace Mnemo.Core.Models.Flashcards;

/// <param name="FactId">Edit the fact to change its content.</param>
public sealed record Flashcard(
    string Id,
    string DeckId,
    FlashcardType Type,
    string Front,
    string Back,
    IReadOnlyList<string> Tags,
    FlashcardCardState State,
    bool IsFlagged,
    IReadOnlyList<FlashcardAttachment> Attachments,
    FlashcardSourceInfo? SourceInfo = null,
    IReadOnlyList<Block>? FrontBlocks = null,
    IReadOnlyList<Block>? BackBlocks = null,
    DateTimeOffset CreatedAt = default,
    DateTimeOffset UpdatedAt = default,
    string? FactId = null,
    string? LayoutKey = null);
