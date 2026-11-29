namespace Mnemo.Core.Models.Flashcards;

/// <summary>Library and deck views read FlashcardDeckSummary instead. They never load the card list.</summary>
public sealed record FlashcardDeckHeader(
    string Id,
    string? FolderId,
    string PresetId,
    string Name,
    string? Description,
    IReadOnlyList<string> Tags,
    int SortOrder,
    DateTimeOffset? LastStudied,
    /// <summary>Stored as an opaque token. The icon set can change without touching saved decks.</summary>
    string? Icon = null,
    DateTimeOffset CreatedAt = default,
    DateTimeOffset UpdatedAt = default);
